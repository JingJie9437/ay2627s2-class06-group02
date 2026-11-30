const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../../src/app');
const {
  pool,
  PASSWORD,
  createFixture,
  removeFixture,
  bookingFor,
} = require('../helpers/qnext.fixtures');
const { deletePatientAccount } = require('../../src/models/PatientAccount.model');
const { issueQueueTicket } = require('../../src/models/Queue.model');
let fixture, patient, admin;
beforeEach(async () => {
  fixture = await createFixture();
  patient = request.agent(app);
  admin = request.agent(app);
  for (const [agent, user] of [
    [patient, fixture.users[0]],
    [admin, fixture.users[2]],
  ])
    expect(
      (await agent.post('/api/auth/login').send({ identifier: user.email, password: PASSWORD }))
        .status,
    ).toBe(200);
});
afterEach(async () => {
  await removeFixture(fixture);
});
afterAll(() => pool.end());
const body = () => ({ password: PASSWORD, confirmation: 'DELETE' });
test('only an authenticated patient can delete their own account', async () => {
  expect((await request(app).delete('/api/patients/me').send(body())).status).toBe(401);
  expect((await admin.delete('/api/patients/me').send(body())).status).toBe(403);
  expect(
    (await patient.delete('/api/patients/me').send({ password: PASSWORD, confirmation: 'delete' }))
      .status,
  ).toBe(400);
  expect(
    (await patient.delete('/api/patients/me').send({ password: 'wrong', confirmation: 'DELETE' }))
      .status,
  ).toBe(400);
  expect((await patient.get('/api/patients/me')).status).toBe(200);
});
test('deletion removes identity/photo, cancels future bookings, retains anonymous history and revokes sessions', async () => {
  const before = (await pool.query('SELECT * FROM users WHERE user_id=$1', [fixture.users[0].id]))
    .rows[0];
  const other = (
    await pool.query('SELECT full_name,email,phone,status FROM users WHERE user_id=$1', [
      fixture.users[1].id,
    ])
  ).rows[0];
  const booking = await patient.post('/api/appointments').send(bookingFor(fixture)).expect(201);
  const { appointmentId } = booking.body.appointment;
  const readTicket = () =>
    pool.query(
      'SELECT ticket_id, queue_number, status, checked_in_at FROM queue_tickets WHERE appointment_id = $1',
      [appointmentId],
    );
  const reserved = (await readTicket()).rows;
  expect(reserved).toHaveLength(1);
  await pool.query(
    "INSERT INTO patient_profile_photos(user_id,image_data,content_type) VALUES($1,$2,'image/png')",
    [fixture.users[0].id, Buffer.from([1, 2, 3])],
  );
  const response = await patient.delete('/api/patients/me').send(body());
  expect(response.status).toBe(200);
  const deleted = (await pool.query('SELECT * FROM users WHERE user_id=$1', [fixture.users[0].id]))
    .rows[0];
  expect(deleted).toMatchObject({
    full_name: 'Deleted patient',
    email: null,
    phone: null,
    date_of_birth: null,
    status: 'SUSPENDED',
    role: 'PATIENT',
  });
  expect(deleted.deleted_at).not.toBeNull();
  expect(await bcrypt.compare(PASSWORD, deleted.password_hash)).toBe(false);
  expect(
    (await pool.query('SELECT status FROM appointments WHERE user_id=$1', [fixture.users[0].id]))
      .rows,
  ).toEqual([{ status: 'CANCELLED' }]);
  expect((await readTicket()).rows).toEqual(reserved);
  expect(
    (
      await pool.query(
        'SELECT event_type FROM appointment_events WHERE appointment_id = $1 ORDER BY event_id',
        [appointmentId],
      )
    ).rows,
  ).toEqual([{ event_type: 'BOOKED' }, { event_type: 'CANCELLED' }]);
  expect(
    (
      await pool.query('SELECT * FROM patient_profile_photos WHERE user_id=$1', [
        fixture.users[0].id,
      ])
    ).rowCount,
  ).toBe(0);
  expect((await patient.get('/api/patients/me')).status).toBe(401);
  expect(
    (
      await request(app)
        .post('/api/auth/login')
        .send({ identifier: before.email, password: PASSWORD })
    ).status,
  ).toBe(401);
  expect(
    (
      await pool.query('SELECT full_name,email,phone,status FROM users WHERE user_id=$1', [
        fixture.users[1].id,
      ])
    ).rows[0],
  ).toEqual(other);
  // Deleted identity can be reused without reactivating the anonymous historical row.
  const fresh = await request(app).post('/api/auth/register').send({
    fullName: 'New Patient',
    email: before.email,
    phone: before.phone,
    password: PASSWORD,
    confirmPassword: PASSWORD,
    agreeTerms: true,
  });
  expect(fresh.status).toBe(201);
  expect(fresh.body.user.id).not.toBe(before.user_id);
  await pool.query('DELETE FROM users WHERE user_id=$1', [fresh.body.user.id]);
});

test('reception cannot check in a preserved booking for an anonymized patient', async () => {
  await patient.delete('/api/patients/me').send(body()).expect(200);
  const client = await pool.connect();
  let appointment;
  try {
    await client.query('BEGIN');
    // Represent a retained historical booking, with a ticket on the clinic date.
    ({
      rows: [appointment],
    } = await client.query(
      `INSERT INTO appointments
       (user_id, service_id, doctor_id, appointment_date, appointment_time, duration_minutes)
       VALUES ($1, $2, $3, (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date, '08:00', 30)
       RETURNING appointment_id, service_id, appointment_date::text`,
      [fixture.users[0].id, fixture.service, fixture.doctors[0]],
    ));
    await issueQueueTicket(client, appointment);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  const rejected = await admin
    .post(`/api/admin/appointments/${appointment.appointment_id}/check-in`)
    .expect(409);
  expect(rejected.body.error).toBe('The patient account is suspended or deleted.');
  expect(
    (
      await pool.query('SELECT checked_in_at FROM queue_tickets WHERE appointment_id = $1', [
        appointment.appointment_id,
      ])
    ).rows,
  ).toEqual([{ checked_in_at: null }]);
});
test.each(['BOOKED', 'CHECKED_IN'])(
  'an active or imminent %s visit blocks deletion without wiping identity',
  async (status) => {
    await pool.query(
      `INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time,duration_minutes,status)
 SELECT $1,$2,$3,(moment AT TIME ZONE 'Asia/Singapore')::date,(moment AT TIME ZONE 'Asia/Singapore')::time,30,$4
 FROM(SELECT clock_timestamp()+INTERVAL '30 minutes' AS moment) value`,
      [fixture.users[0].id, fixture.service, fixture.doctors[0], status],
    );
    const before = (
      await pool.query('SELECT email,phone,password_hash FROM users WHERE user_id=$1', [
        fixture.users[0].id,
      ])
    ).rows[0];
    expect((await patient.delete('/api/patients/me').send(body())).status).toBe(409);
    expect(
      (
        await pool.query('SELECT email,phone,password_hash FROM users WHERE user_id=$1', [
          fixture.users[0].id,
        ])
      ).rows[0],
    ).toEqual(before);
  },
);
test('a password change race prevents deleting with an outdated verified hash', async () => {
  await expect(deletePatientAccount(fixture.users[0].id, 'an-outdated-hash')).rejects.toMatchObject(
    { status: 409 },
  );
  expect((await patient.get('/api/patients/me')).status).toBe(200);
});
test('wrong-password deletion attempts trigger the shared account lockout', async () => {
  for (let i = 0; i < 5; i++) {
    const r = await patient
      .delete('/api/patients/me')
      .send({ password: 'wrong', confirmation: 'DELETE' });
    expect(r.status).toBe(i === 4 ? 423 : 400);
  }
  expect((await patient.delete('/api/patients/me').send(body())).status).toBe(423);
});

test('deletion racing with booking cannot leave an active booking on a deleted account', async () => {
  const [deleted, booked] = await Promise.all([
    patient.delete('/api/patients/me').send(body()),
    patient.post('/api/appointments').send(bookingFor(fixture)),
  ]);
  expect(deleted.status).toBe(200);
  expect([201, 401, 403]).toContain(booked.status);
  expect(
    (
      await pool.query(
        "SELECT count(*)::int AS count FROM appointments WHERE user_id=$1 AND status='BOOKED'",
        [fixture.users[0].id],
      )
    ).rows[0].count,
  ).toBe(0);
  expect(
    (await pool.query('SELECT status FROM users WHERE user_id=$1', [fixture.users[0].id])).rows[0]
      .status,
  ).toBe('SUSPENDED');
});

test('an upload queued behind account deletion cannot restore a personal photo', async () => {
  const { createPhotoPng } = require('../helpers/profilePhoto.fixture');
  const blocker = await pool.connect();
  let deletion, upload;
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT user_id FROM users WHERE user_id=$1 FOR UPDATE', [
      fixture.users[0].id,
    ]);
    deletion = Promise.resolve(patient.delete('/api/patients/me').send(body()));
    async function waitForQueries(count) {
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const waiting = (
          await pool.query(
            "SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND (query LIKE '%deleted_at%' OR query LIKE '%INSERT INTO patient_profile_photos%')",
          )
        ).rows[0].count;
        if (waiting >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw Error('Expected account/photo lock wait was not observed');
    }
    await waitForQueries(1);
    upload = Promise.resolve(
      patient.put('/api/patients/me/photo').set('Content-Type', 'image/png').send(createPhotoPng()),
    );
    await waitForQueries(2);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }
  expect((await deletion).status).toBe(200);
  expect((await upload).status).toBe(404);
  expect(
    (
      await pool.query('SELECT * FROM patient_profile_photos WHERE user_id=$1', [
        fixture.users[0].id,
      ])
    ).rowCount,
  ).toBe(0);
});
