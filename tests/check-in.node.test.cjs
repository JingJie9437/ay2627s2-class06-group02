const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const db = new PGlite();
// PGlite is an isolated, in-memory PostgreSQL engine with one connection.
// Queue leases emulate a pg Pool of size one. Multi-connection lock contention
// must still be exercised on disposable PostgreSQL before merging.
let pending = Promise.resolve();
const pool = {
  query: (...args) => db.query(...args),
  async connect() {
    const previous = pending;
    let release;
    pending = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    return { query: (...args) => db.query(...args), release };
  },
};
const dbPath = require.resolve('../src/models/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: pool };
const { checkInAppointment, listTodayAppointments } = require('../src/models/checkInModel');
const app = require('../src/app');
const secret = 'isolated-check-in-test-secret-only';
const originalSecret = process.env.JWT_SECRET;
const token = (role = 'STAFF', id = 2, options = {}) =>
  jwt.sign({ sub: String(id), role }, secret, { expiresIn: '5m', ...options });
const authenticated = (method, url, role = 'STAFF', id = 2) =>
  request(app)
    [method](url)
    .set('Authorization', `Bearer ${token(role, id)}`);
const clinicToday = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date";

before(async () => {
  process.env.JWT_SECRET = secret;
  await db.exec(fs.readFileSync(path.join(__dirname, '../schema.sql'), 'utf8'));
});
after(async () => {
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
  await db.close();
});
beforeEach(async () => {
  await db.exec(`TRUNCATE queue_tickets, queue_counters, appointments, users RESTART IDENTITY CASCADE;
    INSERT INTO users (full_name, email, password_hash, role) VALUES
    ('Test patient', 'patient@example.test', 'unused-test-hash', 'PATIENT'),
    ('Test receptionist', 'staff@example.test', 'unused-test-hash', 'STAFF');
    INSERT INTO appointments (user_id, service_id, doctor_id, appointment_date, appointment_time)
    VALUES (1, 1, 7, ${clinicToday}, '09:00'), (1, 1, 7, ${clinicToday}, '09:15'),
           (1, 1, 8, ${clinicToday}, '09:00');`);
});

test('check-in creates one WAITING ticket and updates the appointment', async () => {
  const response = await authenticated('post', '/api/appointments/1/check-in');
  assert.equal(response.status, 201);
  assert.equal(response.body.ticket.queue_number, 1);
  assert.equal(response.body.ticket.doctor_id, 7);
  assert.equal(response.body.ticket.status, 'WAITING');
  assert.equal(
    (await db.query('SELECT status FROM appointments WHERE appointment_id=1')).rows[0].status,
    'CHECKED_IN',
  );
});
test('repeated check-in returns 409 and does not consume another queue number', async () => {
  await checkInAppointment(1);
  assert.equal((await authenticated('post', '/api/appointments/1/check-in')).status, 409);
  assert.equal((await checkInAppointment(2)).queue_number, 2);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM queue_tickets')).rows[0].n, 2);
});
test('simultaneous requests for one appointment issue only one ticket', async () => {
  const results = await Promise.allSettled([checkInAppointment(1), checkInAppointment(1)]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.find((result) => result.status === 'rejected').reason.status, 409);
});
test('different appointments receive consecutive doctor-specific numbers', async () => {
  const tickets = await Promise.all([
    checkInAppointment(1),
    checkInAppointment(2),
    checkInAppointment(3),
  ]);
  assert.deepEqual(
    tickets.map((ticket) => ticket.queue_number),
    [1, 2, 1],
  );
});
test('past and future appointments cannot be checked in', async () => {
  for (const offset of [-1, 1]) {
    await db.query(
      `UPDATE appointments SET appointment_date=${clinicToday} + $1::int WHERE appointment_id=1`,
      [offset],
    );
    await assert.rejects(checkInAppointment(1), { status: 409 });
  }
});
test('cancelled and completed appointments cannot be checked in', async () => {
  for (const status of ['CANCELLED', 'COMPLETED']) {
    await db.query('UPDATE appointments SET status=$1 WHERE appointment_id=1', [status]);
    await assert.rejects(checkInAppointment(1), { status: 409 });
  }
});
test('missing appointments return 404', async () => {
  assert.equal((await authenticated('post', '/api/appointments/999/check-in')).status, 404);
});
test('invalid and unsafe appointment IDs return 400', async () => {
  for (const id of ['0', '-1', 'abc', '1.2', '1e2', '2147483648', '9007199254740992']) {
    assert.equal((await authenticated('post', `/api/appointments/${id}/check-in`)).status, 400);
  }
});
test('missing, invalid and expired credentials return 401', async () => {
  const url = '/api/appointments/1/check-in';
  assert.equal((await request(app).post(url)).status, 401);
  assert.equal((await request(app).post(url).set('Authorization', 'Bearer invalid')).status, 401);
  assert.equal(
    (
      await request(app)
        .post(url)
        .set('Authorization', `Bearer ${token('STAFF', 2, { expiresIn: -1 })}`)
    ).status,
    401,
  );
});
test('patients, nonexistent staff and revoked staff are rejected', async () => {
  const url = '/api/appointments/1/check-in';
  assert.equal((await authenticated('post', url, 'PATIENT', 1)).status, 403);
  assert.equal((await authenticated('post', url, 'STAFF', 999)).status, 403);
  assert.equal((await authenticated('post', url, 'STAFF', 1)).status, 403);
  await db.query("UPDATE users SET role='PATIENT' WHERE user_id=2");
  assert.equal((await authenticated('post', url)).status, 403);
});
test('today list excludes other dates and includes issued queue details', async () => {
  await checkInAppointment(1);
  await db.exec(`UPDATE appointments SET appointment_date=${clinicToday}+1 WHERE appointment_id=3`);
  const response = await authenticated('get', '/api/admin/check-in/appointments');
  assert.equal(response.status, 200);
  assert.equal(response.body.appointments.length, 2);
  assert.equal(response.body.appointments[0].queue_number, 1);
  assert.equal(response.body.appointments[0].full_name, 'Test patient');
  assert.equal((await request(app).get('/api/admin/check-in/appointments')).status, 401);
});
test('a checked-in booking still prevents double booking of its doctor slot', async () => {
  await checkInAppointment(1);
  await assert.rejects(
    db.exec(`INSERT INTO appointments (user_id, service_id, doctor_id, appointment_date, appointment_time)
    VALUES (1, 1, 7, ${clinicToday}, '09:00')`),
    { code: '23505' },
  );
});
test('failed ticket creation rolls back appointment and counter changes', async () => {
  await db.exec('ALTER TABLE queue_tickets ADD CONSTRAINT reject_test CHECK (queue_number < 1)');
  try {
    const response = await authenticated('post', '/api/appointments/1/check-in');
    assert.equal(response.status, 500);
    assert.equal(response.body.error, 'Check-in is unavailable. Please try again.');
    assert.equal(
      (await db.query('SELECT status FROM appointments WHERE appointment_id=1')).rows[0].status,
      'BOOKED',
    );
    assert.equal((await db.query('SELECT count(*)::int AS n FROM queue_counters')).rows[0].n, 0);
  } finally {
    await db.exec('ALTER TABLE queue_tickets DROP CONSTRAINT reject_test');
  }
  assert.equal((await checkInAppointment(1)).queue_number, 1);
});
test('the migration preserves bookings and can be applied again', async () => {
  const migration = fs.readFileSync(path.join(__dirname, '../migrations/001-check-in.sql'), 'utf8');
  await db.exec(`ALTER TABLE appointments DROP CONSTRAINT appointments_status_check;
    ALTER TABLE appointments ADD CONSTRAINT appointments_status_check CHECK (status IN ('BOOKED','CANCELLED','COMPLETED'));
    DROP INDEX appointments_doctor_slot_unique;
    CREATE UNIQUE INDEX appointments_doctor_slot_unique ON appointments(doctor_id,appointment_date,appointment_time) WHERE status='BOOKED';`);
  await db.exec(migration);
  await db.exec(migration);
  assert.equal((await listTodayAppointments()).length, 3);
  assert.equal((await checkInAppointment(1)).status, 'WAITING');
});
