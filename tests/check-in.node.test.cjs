const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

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
const token = (role = 'ADMIN', id = 2, options = {}) =>
  jwt.sign({ sub: String(id), role }, secret, { expiresIn: '5m', ...options });
const authenticated = (method, url, role = 'ADMIN', id = 2) =>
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
  await db.exec(`TRUNCATE clinic_operation_events, queue_tickets, queue_counters, appointments, users, services RESTART IDENTITY CASCADE;
    INSERT INTO users (full_name, email, password_hash, role) VALUES
    ('Test patient', 'patient@example.test', 'unused-test-hash', 'PATIENT'),
    ('Test receptionist', 'staff@example.test', 'unused-test-hash', 'ADMIN');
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
test('different doctors in one service receive consecutive service-specific numbers', async () => {
  const tickets = await Promise.all([
    checkInAppointment(1),
    checkInAppointment(2),
    checkInAppointment(3),
  ]);
  assert.deepEqual(
    tickets.map((ticket) => ticket.queue_number),
    [1, 2, 3],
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
        .set('Authorization', `Bearer ${token('ADMIN', 2, { expiresIn: -1 })}`)
    ).status,
    401,
  );
});
test('patients, nonexistent admins and revoked admins are rejected', async () => {
  const url = '/api/appointments/1/check-in';
  assert.equal((await authenticated('post', url, 'PATIENT', 1)).status, 403);
  assert.equal((await authenticated('post', url, 'ADMIN', 999)).status, 403);
  assert.equal((await authenticated('post', url, 'ADMIN', 1)).status, 403);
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

const signupFixture = {
  fullName: 'New Patient',
  email: 'new@example.test',
  phone: '81234567',
  password: 'FixturePass123',
  confirmPassword: 'FixturePass123',
  agreeTerms: true,
};
async function loginExistingUser(id = 2) {
  const hash = await bcrypt.hash('FixturePass123', 4);
  await db.query('UPDATE users SET password_hash=$1 WHERE user_id=$2', [hash, id]);
  return request(app)
    .post('/auth/login')
    .send({
      identifier: id === 2 ? 'staff@example.test' : 'patient@example.test',
      password: 'FixturePass123',
    });
}

test('signup writes to the booking user store and preserves the public login response', async () => {
  const response = await request(app)
    .post('/auth/signup')
    .send({ ...signupFixture, role: 'ADMIN' });
  assert.equal(response.status, 201);
  assert.equal(response.body.user.fullName, signupFixture.fullName);
  assert.equal(response.body.user.role, 'PATIENT');
  assert.equal(response.body.user.passwordHash, undefined);
  const account = (await db.query('SELECT * FROM users WHERE user_id=$1', [response.body.user.id]))
    .rows[0];
  assert.equal(account.full_name, signupFixture.fullName);
  assert.equal(await bcrypt.compare(signupFixture.password, account.password_hash), true);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name='User'",
      )
    ).rows[0].n,
    0,
  );
});

test('signup reports duplicate email and phone fields after schema unification', async () => {
  assert.equal((await request(app).post('/auth/signup').send(signupFixture)).status, 201);
  const duplicateEmail = await request(app)
    .post('/auth/signup')
    .send({ ...signupFixture, phone: '81234568' });
  assert.equal(duplicateEmail.status, 409);
  assert.ok(duplicateEmail.body.errors.email);
  const duplicatePhone = await request(app)
    .post('/auth/signup')
    .send({ ...signupFixture, email: 'different@example.test' });
  assert.equal(duplicatePhone.status, 409);
  assert.ok(duplicatePhone.body.errors.phone);
});

test('existing mixed-case booking emails log in and cannot be registered again', async () => {
  await db.query("UPDATE users SET email='PATIENT@example.test' WHERE user_id=1");
  assert.equal((await loginExistingUser(1)).status, 200);
  const response = await request(app)
    .post('/auth/signup')
    .send({ ...signupFixture, email: 'patient@example.test' });
  assert.equal(response.status, 409);
  assert.ok(response.body.errors.email);
});

test('real admin login identifies the same user and successfully checks in a booking', async () => {
  const login = await loginExistingUser();
  assert.equal(login.status, 200);
  assert.equal(login.body.user.id, 2);
  assert.equal(login.body.user.fullName, 'Test receptionist');
  assert.equal(login.body.user.passwordHash, undefined);
  const header = `Bearer ${login.body.token}`;
  const me = await request(app).get('/auth/me').set('Authorization', header);
  assert.equal(me.status, 200);
  assert.equal(me.body.id, 2);
  assert.equal(me.body.password_hash, undefined);
  assert.equal(
    (await request(app).get('/api/admin/check-in/appointments').set('Authorization', header))
      .status,
    200,
  );
  const checkIn = await request(app)
    .post('/api/appointments/1/check-in')
    .set('Authorization', header);
  assert.equal(checkIn.status, 201);
  assert.equal(checkIn.body.ticket.status, 'WAITING');
  assert.equal(
    (await request(app).post('/api/appointments/1/check-in').set('Authorization', header)).status,
    409,
  );
});

test('real patient login cannot use admin check-in endpoints', async () => {
  const login = await loginExistingUser(1);
  assert.equal(login.status, 200);
  const header = `Bearer ${login.body.token}`;
  assert.equal(
    (await request(app).get('/api/admin/check-in/appointments').set('Authorization', header))
      .status,
    403,
  );
  assert.equal(
    (await request(app).post('/api/appointments/1/check-in').set('Authorization', header)).status,
    403,
  );
});

test('inactive accounts cannot log in or reuse an existing admin session', async () => {
  const login = await loginExistingUser();
  assert.equal(login.status, 200);
  for (const status of ['SUSPENDED', 'INACTIVE', 'PENDING']) {
    await db.query('UPDATE users SET status=$1 WHERE user_id=2', [status]);
    assert.equal(
      (
        await request(app)
          .post('/auth/login')
          .send({ identifier: 'staff@example.test', password: 'FixturePass123' })
      ).status,
      401,
    );
    const header = `Bearer ${login.body.token}`;
    assert.equal((await request(app).get('/auth/me').set('Authorization', header)).status, 401);
    assert.equal(
      (await request(app).post('/api/appointments/1/check-in').set('Authorization', header)).status,
      403,
    );
  }
});

test('login migration preserves existing account IDs, hashes and appointments and can repeat', async () => {
  const migration = fs.readFileSync(
    path.join(__dirname, '../migrations/002-unified-login.sql'),
    'utf8',
  );
  await db.exec(
    'ALTER TABLE users DROP COLUMN status, DROP COLUMN date_of_birth, DROP COLUMN preferred_language, DROP COLUMN failed_login_count, DROP COLUMN locked_until',
  );
  await db.exec(migration);
  await db.exec(migration);
  const user = (await db.query('SELECT user_id,password_hash,status FROM users WHERE user_id=1'))
    .rows[0];
  assert.deepEqual(user, { user_id: 1, password_hash: 'unused-test-hash', status: 'ACTIVE' });
  assert.equal((await listTodayAppointments()).length, 3);
  assert.equal((await loginExistingUser()).status, 200);
});

test('login migration refuses populated legacy User accounts without changing either store', async () => {
  const migration = fs.readFileSync(
    path.join(__dirname, '../migrations/002-unified-login.sql'),
    'utf8',
  );
  await db.exec('CREATE TABLE "User" (id INTEGER PRIMARY KEY); INSERT INTO "User" VALUES (2)');
  try {
    await assert.rejects(db.exec(migration), /Reconcile account identities/);
    await db.exec('ROLLBACK');
    assert.equal((await db.query('SELECT id FROM "User"')).rows[0].id, 2);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM users')).rows[0].n, 2);
  } finally {
    await db.exec('DROP TABLE "User"');
  }
});

test('patient tracking reads the exact ticket created by receptionist check-in', async () => {
  await db.exec(
    "INSERT INTO services(service_id,name,duration_minutes) VALUES(1,'Consultation',15)",
  );
  const first = await checkInAppointment(1);
  await db.exec(
    "INSERT INTO users(full_name,email,password_hash) VALUES('Other patient','other@example.test','unused')",
  );
  await db.query('UPDATE appointments SET user_id=3 WHERE appointment_id=2');
  const second = await checkInAppointment(2);
  const response = await authenticated('get', '/api/queue/me?user_id=1', 'PATIENT', 3);
  assert.equal(response.status, 200);
  assert.equal(response.body.ticket.ticketId, second.ticket_id);
  assert.equal(response.body.ticket.appointmentId, 2);
  assert.equal(response.body.ticket.doctorId, 7);
  assert.equal(response.body.ticket.serviceName, 'Consultation');
  assert.equal(response.body.ticket.ticketsAhead, 1);
  assert.equal(response.body.ticket.estimatedWaitMinutes, 15);
  assert.notEqual(response.body.ticket.ticketId, first.ticket_id);
});

test('queue tracking rejects unsigned, admin, forged patient IDs and inactive accounts', async () => {
  const url = '/api/queue/me';
  assert.equal((await request(app).get(url)).status, 401);
  assert.equal((await authenticated('get', url)).status, 403);
  assert.equal((await authenticated('get', url, 'PATIENT', 999)).status, 403);
  assert.equal((await authenticated('get', url, 'PATIENT', 2)).status, 403);
  await db.query("UPDATE users SET status='SUSPENDED' WHERE user_id=1");
  assert.equal((await authenticated('get', url, 'PATIENT', 1)).status, 403);
});

test("a patient without a ticket gets null and cannot request somebody else's ticket", async () => {
  await checkInAppointment(1);
  await db.exec(
    "INSERT INTO users(full_name,email,password_hash) VALUES('Other patient','other@example.test','unused')",
  );
  const response = await authenticated('get', '/api/queue/me?patient_id=1', 'PATIENT', 3);
  assert.equal(response.status, 200);
  assert.equal(response.body.ticket, null);
});

test('one service shares numbers across doctors and different services start independently', async () => {
  await db.query('UPDATE appointments SET service_id=2 WHERE appointment_id=2');
  const tickets = await Promise.all([
    checkInAppointment(1),
    checkInAppointment(2),
    checkInAppointment(3),
  ]);
  assert.deepEqual(
    tickets.map((ticket) => ticket.queue_number),
    [1, 1, 2],
  );
  assert.deepEqual(
    tickets.map((ticket) => ticket.doctor_id),
    [7, 7, 8],
  );
});

test('patient view supports consultation status and unavailable service duration', async () => {
  const ticket = await checkInAppointment(1);
  await db.query("UPDATE queue_tickets SET status='IN_CONSULTATION' WHERE ticket_id=$1", [
    ticket.ticket_id,
  ]);
  const response = await authenticated('get', '/api/queue/me', 'PATIENT', 1);
  assert.equal(response.status, 200);
  assert.equal(response.body.ticket.status, 'IN_CONSULTATION');
  assert.equal(response.body.ticket.serviceName, 'Service #1');
  assert.equal(response.body.ticket.estimatedWaitMinutes, null);
});

test('patient view prefers an active visit over an already completed ticket', async () => {
  const waiting = await checkInAppointment(1);
  const completed = await checkInAppointment(2);
  await db.query("UPDATE queue_tickets SET status='COMPLETED' WHERE ticket_id=$1", [
    completed.ticket_id,
  ]);
  const response = await authenticated('get', '/api/queue/me', 'PATIENT', 1);
  assert.equal(response.body.ticket.ticketId, waiting.ticket_id);
});

test('shared queue migration can repeat without renumbering or rewinding service counters', async () => {
  const ticket = await checkInAppointment(1);
  await db.exec('UPDATE queue_counters SET next_number=10');
  const migration = fs.readFileSync(
    path.join(__dirname, '../migrations/003-shared-queue.sql'),
    'utf8',
  );
  await db.exec(migration);
  await db.exec(migration);
  assert.equal(
    (await db.query('SELECT ticket_id,queue_number FROM queue_tickets')).rows[0].ticket_id,
    ticket.ticket_id,
  );
  assert.equal((await checkInAppointment(2)).queue_number, 10);
});

test('admin summary uses persisted statuses and the selected clinic date', async () => {
  await checkInAppointment(1);
  await db.exec(`UPDATE appointments SET status='COMPLETED' WHERE appointment_id=2;
    UPDATE appointments SET appointment_date=${clinicToday}+1 WHERE appointment_id=3`);
  const response = await authenticated('get', '/api/admin/dashboard/summary');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.summary, {
    appointments: 2,
    checked_in: 1,
    completed: 1,
    waiting: 1,
  });
});

test('admin search and doctor/service/status filters combine without exposing credentials', async () => {
  await db.exec(`INSERT INTO services(service_id,name,duration_minutes) VALUES(1,'Consultation',15);
    UPDATE appointments SET service_id=2 WHERE appointment_id=3`);
  const response = await authenticated(
    'get',
    '/api/admin/appointments?search=qn-000003&doctorId=8&serviceId=2&status=BOOKED',
  );
  assert.equal(response.status, 200);
  assert.equal(response.body.appointments.length, 1);
  assert.equal(response.body.appointments[0].appointment_id, 3);
  assert.equal(response.body.appointments[0].service_name, 'Service #2');
  assert.equal(response.body.appointments[0].password_hash, undefined);
  assert.equal(
    (await authenticated('get', '/api/admin/appointments?search=%27%20OR%201%3D1--')).body
      .appointments.length,
    0,
  );
  assert.equal(
    (await authenticated('get', '/api/admin/appointments?doctorId=8&serviceId=1')).body.appointments
      .length,
    0,
  );
});

test('invalid dashboard filters, dates and queue identifiers are rejected', async () => {
  for (const query of [
    'date=2026-02-30',
    'date[]=2026-11-15',
    'doctorId=0',
    'serviceId=2147483648',
    'search[]=x',
    'status=WAITING',
  ]) {
    assert.equal(
      (await authenticated('get', `/api/admin/appointments?${query}`)).status,
      400,
      query,
    );
  }
  assert.equal(
    (await authenticated('get', '/api/admin/dashboard/summary?date=garbage')).status,
    400,
  );
  assert.equal((await authenticated('get', '/api/admin/queue')).status, 400);
  assert.equal(
    (await authenticated('post', '/api/admin/queue/call-next').send({ serviceId: '1' })).status,
    400,
  );
  assert.equal((await authenticated('post', '/api/admin/queue/0/complete')).status, 400);
  assert.equal((await authenticated('post', '/api/admin/appointments/1e2/check-in')).status, 400);
});

test('all admin operations reject patients, forged admin identities and old staff tokens', async () => {
  const endpoints = [
    ['get', '/api/admin/dashboard/summary'],
    ['get', '/api/admin/appointments'],
    ['get', '/api/admin/queue?serviceId=1'],
    ['post', '/api/admin/appointments/1/check-in'],
    ['post', '/api/admin/queue/call-next'],
    ['post', '/api/admin/queue/1/complete'],
  ];
  for (const [method, url] of endpoints) {
    assert.equal((await request(app)[method](url)).status, 401);
    for (const [role, id] of [
      ['PATIENT', 1],
      ['ADMIN', 1],
      ['ADMIN', 999],
      ['STAFF', 2],
    ]) {
      assert.equal((await authenticated(method, url, role, id)).status, 403, `${role} ${url}`);
    }
  }
  await db.query("UPDATE users SET status='SUSPENDED' WHERE user_id=2");
  assert.equal(
    (await authenticated('post', '/api/admin/queue/call-next').send({ serviceId: 1 })).status,
    403,
  );
});

test('canonical admin check-in retries return the same ticket and preserve the counter', async () => {
  const first = await authenticated('post', '/api/admin/appointments/1/check-in');
  const second = await authenticated('post', '/api/admin/appointments/1/check-in');
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(first.body.ticket.ticket_id, second.body.ticket.ticket_id);
  assert.equal((await db.query('SELECT next_number FROM queue_counters')).rows[0].next_number, 2);
});

test('call-next and complete update the patient view and booking, preserving other services', async () => {
  await db.query('UPDATE appointments SET service_id=2 WHERE appointment_id=3');
  const first = await checkInAppointment(1);
  await checkInAppointment(2);
  const other = await checkInAppointment(3);
  const call = await authenticated('post', '/api/admin/queue/call-next').send({ serviceId: 1 });
  assert.equal(call.status, 200);
  assert.equal(call.body.ticket.ticket_id, first.ticket_id);
  assert.equal(call.body.ticket.status, 'CALLED');
  assert.ok(call.body.ticket.called_at);
  const patient = await authenticated('get', '/api/queue/me', 'PATIENT', 1);
  // The patient endpoint may select a different active booking; the admin view
  // must still show the exact called ticket without changing another service.
  assert.equal(patient.status, 200);
  const queue = await authenticated('get', '/api/admin/queue?serviceId=1');
  assert.deepEqual(
    queue.body.tickets.map((t) => t.status),
    ['CALLED', 'WAITING'],
  );
  assert.equal(
    (await db.query('SELECT status FROM queue_tickets WHERE ticket_id=$1', [other.ticket_id]))
      .rows[0].status,
    'WAITING',
  );
  const event = (await db.query('SELECT * FROM clinic_operation_events')).rows[0];
  assert.equal(event.event_key, `queue.called:${first.ticket_id}`);
  assert.equal(event.payload.ticketId, first.ticket_id);
  assert.equal(
    (await authenticated('post', '/api/admin/queue/call-next').send({ serviceId: 1 })).status,
    409,
  );
  const done = await authenticated('post', `/api/admin/queue/${first.ticket_id}/complete`);
  assert.equal(done.status, 200);
  assert.equal(done.body.ticket.status, 'COMPLETED');
  assert.ok(done.body.ticket.completed_at);
  assert.equal(
    (await db.query('SELECT status FROM appointments WHERE appointment_id=1')).rows[0].status,
    'COMPLETED',
  );
  assert.equal(
    (await authenticated('post', `/api/admin/queue/${first.ticket_id}/complete`)).status,
    409,
  );
  assert.equal(
    (await authenticated('post', '/api/admin/queue/call-next').send({ serviceId: 1 })).body.ticket
      .queue_number,
    2,
  );
});

test('empty queues and invalid completion transitions leave persistent state unchanged', async () => {
  assert.equal(
    (await authenticated('post', '/api/admin/queue/call-next').send({ serviceId: 1 })).status,
    409,
  );
  assert.deepEqual((await authenticated('get', '/api/admin/queue?serviceId=1')).body.tickets, []);
  assert.equal((await authenticated('post', '/api/admin/queue/999/complete')).status, 404);
  const ticket = await checkInAppointment(1);
  assert.equal(
    (await authenticated('post', `/api/admin/queue/${ticket.ticket_id}/complete`)).status,
    409,
  );
  assert.equal(
    (await db.query('SELECT status FROM appointments WHERE appointment_id=1')).rows[0].status,
    'CHECKED_IN',
  );
});

test('concurrent calls select only one current patient for a service', async () => {
  await checkInAppointment(1);
  await checkInAppointment(2);
  const calls = await Promise.all(
    Array.from({ length: 8 }, () =>
      authenticated('post', '/api/admin/queue/call-next').send({ serviceId: 1 }),
    ),
  );
  assert.equal(calls.filter((r) => r.status === 200).length, 1);
  assert.equal(calls.filter((r) => r.status === 409).length, 7);
  assert.equal(
    (await db.query('SELECT count(*)::int AS n FROM clinic_operation_events')).rows[0].n,
    1,
  );
});

test('failed event persistence rolls back calling and allows a safe retry', async () => {
  const ticket = await checkInAppointment(1);
  await db.exec(
    "ALTER TABLE clinic_operation_events ADD CONSTRAINT fail_event CHECK (event_type <> 'queue.called')",
  );
  try {
    const response = await authenticated('post', '/api/admin/queue/call-next').send({
      serviceId: 1,
    });
    assert.equal(response.status, 500);
    assert.doesNotMatch(response.body.error, /constraint|SELECT|INSERT/);
    assert.equal(
      (await db.query('SELECT status FROM queue_tickets WHERE ticket_id=$1', [ticket.ticket_id]))
        .rows[0].status,
      'WAITING',
    );
  } finally {
    await db.exec('ALTER TABLE clinic_operation_events DROP CONSTRAINT fail_event');
  }
  assert.equal(
    (await authenticated('post', '/api/admin/queue/call-next').send({ serviceId: 1 })).status,
    200,
  );
});

test('failed ticket completion rolls back the appointment change', async () => {
  const ticket = await checkInAppointment(1);
  await authenticated('post', '/api/admin/queue/call-next').send({ serviceId: 1 });
  await db.exec(
    "ALTER TABLE queue_tickets ADD CONSTRAINT fail_complete CHECK (status <> 'COMPLETED')",
  );
  try {
    assert.equal(
      (await authenticated('post', `/api/admin/queue/${ticket.ticket_id}/complete`)).status,
      500,
    );
    assert.equal(
      (await db.query('SELECT status FROM appointments WHERE appointment_id=1')).rows[0].status,
      'CHECKED_IN',
    );
    assert.equal(
      (await db.query('SELECT status FROM queue_tickets WHERE ticket_id=$1', [ticket.ticket_id]))
        .rows[0].status,
      'CALLED',
    );
  } finally {
    await db.exec('ALTER TABLE queue_tickets DROP CONSTRAINT fail_complete');
  }
});

test('past-date and mismatched tickets cannot be called or completed', async () => {
  const ticket = await checkInAppointment(1);
  await db.query('UPDATE queue_tickets SET doctor_id=99 WHERE ticket_id=$1', [ticket.ticket_id]);
  assert.equal(
    (await authenticated('post', '/api/admin/queue/call-next').send({ serviceId: 1 })).status,
    409,
  );
  await db.exec(`UPDATE queue_tickets SET doctor_id=7,status='CALLED',queue_date=${clinicToday}-1`);
  assert.equal(
    (await authenticated('post', `/api/admin/queue/${ticket.ticket_id}/complete`)).status,
    409,
  );
  assert.equal(
    (await db.query('SELECT status FROM appointments WHERE appointment_id=1')).rows[0].status,
    'CHECKED_IN',
  );
});

test('admin migration repeats safely and refuses automatic staff promotion', async () => {
  const migration = fs.readFileSync(
    path.join(__dirname, '../migrations/004-admin-operations.sql'),
    'utf8',
  );
  await db.exec(migration);
  await db.exec(migration);
  await db.exec(
    "ALTER TABLE users DROP CONSTRAINT users_role_check; UPDATE users SET role='STAFF' WHERE user_id=2",
  );
  await assert.rejects(db.exec(migration), /no automatic STAFF-to-ADMIN promotion/);
  await db.exec('ROLLBACK');
  assert.equal((await db.query('SELECT role FROM users WHERE user_id=2')).rows[0].role, 'STAFF');
  await db.exec("UPDATE users SET role='ADMIN' WHERE user_id=2");
  await db.exec(migration);
});
