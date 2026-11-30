const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const {
  pool,
  DATE,
  NEXT_DATE,
  PASSWORD,
  createFixture,
  resetFixture,
  removeFixture,
  bookingFor,
} = require('../helpers/qnext.fixtures');

jest.setTimeout(15000);
let fixture;
let patients;
let admin;
let token;

beforeAll(async () => {
  fixture = await createFixture();
  patients = [];
  for (const user of fixture.users) {
    const agent = request.agent(app);
    const response = await agent
      .post('/api/auth/login')
      .send({ identifier: user.email, password: PASSWORD });
    expect(response.status).toBe(200);
    if (user.role === 'PATIENT') patients.push(agent);
    else admin = agent;
    if (!token) token = response.body.token;
  }
});

beforeEach(async () => resetFixture(fixture));
afterAll(async () => {
  await removeFixture(fixture);
  await pool.end();
});

async function book(patient = 0, time = '10:00', doctor = 0) {
  return patients[patient].post('/api/appointments').send(bookingFor(fixture, time, doctor));
}

test('login cookie and bearer token identify the actual active patient', async () => {
  const response = await request(app)
    .get('/api/patients/me')
    .set('Authorization', `Bearer ${token}`);
  expect(response.status).toBe(200);
  expect(response.body.userId).toBe(fixture.users[0].id);
  expect((await patients[0].get('/api/auth/me')).body.id).toBe(fixture.users[0].id);
});

test.each([
  ['get', '/api/appointments/me'],
  ['post', '/api/appointments'],
  ['patch', '/api/appointments/1'],
  ['post', '/api/appointments/1/cancel'],
])('requires authentication for %s %s', async (method, url) => {
  expect((await request(app)[method](url).send({})).status).toBe(401);
});

test('rejects expired, invalid-subject, forged and malformed-cookie sessions', async () => {
  for (const value of [
    jwt.sign({ sub: String(fixture.users[0].id), role: 'PATIENT' }, process.env.JWT_SECRET, {
      expiresIn: -1,
    }),
    jwt.sign({ sub: 'invalid', role: 'PATIENT' }, process.env.JWT_SECRET),
    'forged',
  ]) {
    expect(
      (await request(app).get('/api/appointments/me').set('Authorization', `Bearer ${value}`))
        .status,
    ).toBe(401);
  }
  expect(
    (await request(app).get('/api/appointments/me').set('Cookie', 'qnext_session=%ZZ')).status,
  ).toBe(401);
});

test('revokes access for a suspended account even with an existing session', async () => {
  await pool.query("UPDATE users SET status = 'SUSPENDED' WHERE user_id = $1", [
    fixture.users[0].id,
  ]);
  expect((await patients[0].get('/api/appointments/me')).status).toBe(401);
  expect((await book()).status).toBe(401);
});

test('denies admin access to patient APIs and patient access to admin APIs', async () => {
  expect((await admin.get('/api/appointments/me')).status).toBe(403);
  expect((await admin.post('/api/appointments').send(bookingFor(fixture))).status).toBe(403);
  expect((await patients[0].get('/api/admin/services')).status).toBe(403);
});

test('profile changes persist and identity/role fields cannot be supplied', async () => {
  const response = await patients[0]
    .patch('/api/patients/me')
    .send({ fullName: 'Updated Day Five Patient' });
  expect(response.status).toBe(200);
  expect((await patients[0].get('/api/patients/me')).body.fullName).toBe(
    'Updated Day Five Patient',
  );
  expect((await patients[0].patch('/api/patients/me').send({ role: 'ADMIN' })).status).toBe(400);
  expect(
    (await patients[0].patch('/api/patients/me').send({ userId: fixture.users[1].id })).status,
  ).toBe(400);
});

test('books a persisted appointment and retrieves only the owning patient history', async () => {
  const response = await book();
  expect(response.status).toBe(201);
  expect(response.body.appointment).toMatchObject({
    userId: fixture.users[0].id,
    status: 'BOOKED',
  });
  const id = response.body.appointment.appointmentId;
  expect(
    (await pool.query('SELECT duration_minutes FROM appointments WHERE appointment_id = $1', [id]))
      .rows[0].duration_minutes,
  ).toBe(30);
  expect((await patients[0].get('/api/appointments/me')).body.map((a) => a.appointmentId)).toEqual([
    id,
  ]);
  expect((await patients[1].get('/api/appointments/me')).body).toEqual([]);
});

test('rejects supplied identity and past appointments without writing records', async () => {
  expect(
    (
      await patients[0]
        .post('/api/appointments')
        .send({ ...bookingFor(fixture), userId: fixture.users[1].id })
    ).status,
  ).toBe(400);
  expect(
    (
      await patients[0]
        .post('/api/appointments')
        .send({ ...bookingFor(fixture), appointmentDate: '2020-01-01' })
    ).status,
  ).toBe(400);
  expect((await patients[0].get('/api/appointments/me')).body).toEqual([]);
});

test('rejects IDs beyond PostgreSQL integer range before executing business queries', async () => {
  expect(
    (
      await patients[0]
        .post('/api/appointments')
        .send({ ...bookingFor(fixture), doctorId: 2147483648 })
    ).status,
  ).toBe(400);
  expect((await patients[0].post('/api/appointments/2147483648/cancel')).status).toBe(400);
  expect(
    (
      await patients[0]
        .patch('/api/appointments/2147483648')
        .send({ appointmentDate: DATE, appointmentTime: '10:00' })
    ).status,
  ).toBe(400);
});

test.each(['doctor', 'service', 'assignment', 'hours', 'duration', 'midnight'])(
  'rejects unavailable %s',
  async (kind) => {
    let time = '10:00';
    if (kind === 'doctor')
      await pool.query('UPDATE doctors SET is_active = FALSE WHERE doctor_id = $1', [
        fixture.doctors[0],
      ]);
    if (kind === 'service')
      await pool.query('UPDATE services SET is_active = FALSE WHERE service_id = $1', [
        fixture.service,
      ]);
    if (kind === 'assignment')
      await pool.query('DELETE FROM doctor_services WHERE doctor_id = $1', [fixture.doctors[0]]);
    if (kind === 'hours') time = '07:30';
    if (kind === 'duration') time = '17:45';
    if (kind === 'midnight') {
      await pool.query(
        "UPDATE doctor_schedules SET start_time = '23:00', end_time = '23:59' WHERE doctor_id = $1",
        [fixture.doctors[0]],
      );
      time = '23:45';
    }
    expect((await book(0, time)).status).toBe(['hours', 'midnight'].includes(kind) ? 400 : 409);
    expect((await patients[0].get('/api/appointments/me')).body).toEqual([]);
  },
);

test('rejects overlapping intervals and accepts the exact end boundary', async () => {
  expect((await book()).status).toBe(201);
  expect((await book(1, '10:00')).status).toBe(409);
  expect((await book(1, '10:15')).status).toBe(409);
  expect((await book(1, '10:30')).status).toBe(201);
});

test('rejects patient overlap across different doctors', async () => {
  expect((await book()).status).toBe(201);
  expect((await book(0, '10:15', 1)).status).toBe(409);
});

test('keeps the booked duration when a service duration later changes', async () => {
  expect((await book()).status).toBe(201);
  await pool.query('UPDATE services SET duration_minutes = 10 WHERE service_id = $1', [
    fixture.service,
  ]);
  expect((await book(1, '10:15')).status).toBe(409);
});

test('detects an overlapping legacy appointment that crosses midnight', async () => {
  const id = (await book()).body.appointment.appointmentId;
  await pool.query(
    "UPDATE appointments SET appointment_date = appointment_date - 1, appointment_time = '23:45', duration_minutes = 540 WHERE appointment_id = $1",
    [id],
  );
  await pool.query(
    "UPDATE doctor_schedules SET start_time = '08:00', end_time = '10:00' WHERE doctor_id = $1 AND date = $2",
    [fixture.doctors[0], NEXT_DATE],
  );
  expect(
    (
      await patients[1]
        .post('/api/appointments')
        .send({ ...bookingFor(fixture, '08:00'), appointmentDate: NEXT_DATE })
    ).status,
  ).toBe(409);
});

test('checked-in appointments still occupy their interval and cannot be cancelled or moved', async () => {
  const id = (await book()).body.appointment.appointmentId;
  await pool.query("UPDATE appointments SET status = 'CHECKED_IN' WHERE appointment_id = $1", [id]);
  expect((await book(1, '10:15')).status).toBe(409);
  expect((await patients[0].post(`/api/appointments/${id}/cancel`)).status).toBe(404);
  expect(
    (
      await patients[0]
        .patch(`/api/appointments/${id}`)
        .send({ appointmentDate: NEXT_DATE, appointmentTime: '11:00' })
    ).status,
  ).toBe(404);
});

test('reschedules an owned appointment, preserving identity and excluding itself', async () => {
  const id = (await book()).body.appointment.appointmentId;
  expect(
    (
      await patients[0]
        .patch(`/api/appointments/${id}`)
        .send({ appointmentDate: DATE, appointmentTime: '10:00' })
    ).status,
  ).toBe(200);
  const response = await patients[0]
    .patch(`/api/appointments/${id}`)
    .send({ appointmentDate: NEXT_DATE, appointmentTime: '11:00' });
  expect(response.status).toBe(200);
  expect(response.body.appointment).toMatchObject({
    appointmentId: id,
    appointmentDate: NEXT_DATE,
    appointmentTime: '11:00:00',
  });
});

test('reschedule conflict rolls back and preserves the original appointment', async () => {
  const id = (await book()).body.appointment.appointmentId;
  expect((await book(1, '11:00')).status).toBe(201);
  expect(
    (
      await patients[0]
        .patch(`/api/appointments/${id}`)
        .send({ appointmentDate: DATE, appointmentTime: '11:15' })
    ).status,
  ).toBe(409);
  expect((await patients[0].get('/api/appointments/me')).body[0].appointmentTime).toBe('10:00:00');
});

test('cannot reschedule into the same patient appointment with another doctor', async () => {
  const id = (await book()).body.appointment.appointmentId;
  expect((await book(0, '11:00', 1)).status).toBe(201);
  expect(
    (
      await patients[0]
        .patch(`/api/appointments/${id}`)
        .send({ appointmentDate: DATE, appointmentTime: '11:15' })
    ).status,
  ).toBe(409);
});

test('another patient cannot reschedule or cancel an appointment', async () => {
  const id = (await book()).body.appointment.appointmentId;
  expect((await patients[1].post(`/api/appointments/${id}/cancel`)).status).toBe(404);
  expect(
    (
      await patients[1]
        .patch(`/api/appointments/${id}`)
        .send({ appointmentDate: DATE, appointmentTime: '11:00' })
    ).status,
  ).toBe(404);
  expect((await patients[0].get('/api/appointments/me')).body[0].status).toBe('BOOKED');
});

test('cancels once, preserves history and releases the slot for a new booking', async () => {
  const id = (await book()).body.appointment.appointmentId;
  expect((await patients[0].post(`/api/appointments/${id}/cancel`)).status).toBe(200);
  expect((await patients[0].post(`/api/appointments/${id}/cancel`)).status).toBe(404);
  expect((await patients[0].get('/api/appointments/me')).body[0].status).toBe('CANCELLED');
  expect((await book(1)).status).toBe(201);
});

test.each(['COMPLETED', 'past'])('cannot cancel or reschedule %s appointments', async (state) => {
  const id = (await book()).body.appointment.appointmentId;
  if (state === 'past')
    await pool.query(
      "UPDATE appointments SET appointment_date = '2020-01-01' WHERE appointment_id = $1",
      [id],
    );
  else
    await pool.query('UPDATE appointments SET status = $1 WHERE appointment_id = $2', [state, id]);
  expect((await patients[0].post(`/api/appointments/${id}/cancel`)).status).toBe(404);
  expect(
    (
      await patients[0]
        .patch(`/api/appointments/${id}`)
        .send({ appointmentDate: NEXT_DATE, appointmentTime: '11:00' })
    ).status,
  ).toBe(404);
});

test('simultaneous bookings by different patients reserve only one overlapping doctor interval', async () => {
  // Hold the doctor lock until both requests are actually waiting in PostgreSQL.
  // This proves contention instead of relying only on Promise scheduling.
  const blocker = await pool.connect();
  let pending;
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT doctor_id FROM doctors WHERE doctor_id = $1 FOR UPDATE', [
      fixture.doctors[0],
    ]);
    pending = Promise.all([book(0, '10:00'), book(1, '10:15')]);
    let waiting = 0;
    const deadline = Date.now() + 5000;
    while (waiting < 2 && Date.now() < deadline) {
      waiting = (
        await pool.query(
          `SELECT count(*)::int AS count FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'
           AND query LIKE '%FROM doctors%'`,
        )
      ).rows[0].count;
      if (waiting < 2) await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(waiting).toBeGreaterThanOrEqual(2);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }
  const responses = await pending;
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(
    (
      await pool.query('SELECT count(*)::int AS count FROM appointments WHERE doctor_id = $1', [
        fixture.doctors[0],
      ])
    ).rows[0].count,
  ).toBe(1);
});

test('simultaneous bookings by one patient on different doctors cannot overlap', async () => {
  const responses = await Promise.all([book(0, '10:00', 0), book(0, '10:15', 1)]);
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
});

test('simultaneous reschedule and booking cannot claim overlapping doctor intervals', async () => {
  const id = (await book(0, '09:00')).body.appointment.appointmentId;
  const responses = await Promise.all([
    patients[0]
      .patch(`/api/appointments/${id}`)
      .send({ appointmentDate: DATE, appointmentTime: '11:00' }),
    book(1, '11:15'),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual(expect.arrayContaining([409]));
  expect(responses.filter((r) => [200, 201].includes(r.status))).toHaveLength(1);
});

test('simultaneous reschedules for the same doctor do not deadlock', async () => {
  const first = (await book(0, '09:00')).body.appointment.appointmentId;
  const second = (await book(1, '10:00')).body.appointment.appointmentId;
  const responses = await Promise.all([
    patients[0]
      .patch(`/api/appointments/${first}`)
      .send({ appointmentDate: DATE, appointmentTime: '10:00' }),
    patients[1]
      .patch(`/api/appointments/${second}`)
      .send({ appointmentDate: DATE, appointmentTime: '09:00' }),
  ]);
  expect(responses.map((r) => r.status)).toEqual([409, 409]);
});

test('simultaneous cancellation and rescheduling never revive a cancelled booking', async () => {
  const id = (await book()).body.appointment.appointmentId;
  const [cancel, reschedule] = await Promise.all([
    patients[0].post(`/api/appointments/${id}/cancel`),
    patients[0]
      .patch(`/api/appointments/${id}`)
      .send({ appointmentDate: DATE, appointmentTime: '11:00' }),
  ]);
  expect(cancel.status).toBe(200);
  expect([200, 404]).toContain(reschedule.status);
  expect((await patients[0].get('/api/appointments/me')).body[0].status).toBe('CANCELLED');
});

test.each(['cancel', 'reschedule'])(
  '%s rechecks eligibility after waiting past the one-hour cutoff',
  async (operation) => {
    const id = (await book()).body.appointment.appointmentId;
    await pool.query(
      `WITH target AS (SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore') +
                           INTERVAL '1 hour 2 seconds' AS starts)
     UPDATE appointments SET appointment_date = target.starts::date,
                             appointment_time = target.starts::time
     FROM target WHERE appointment_id = $1`,
      [id],
    );
    const blocker = await pool.connect();
    let pending;
    try {
      await blocker.query('BEGIN');
      await blocker.query(
        'SELECT appointment_id FROM appointments WHERE appointment_id = $1 FOR UPDATE',
        [id],
      );
      pending = Promise.resolve(
        operation === 'cancel'
          ? patients[0].post(`/api/appointments/${id}/cancel`)
          : patients[0]
              .patch(`/api/appointments/${id}`)
              .send({ appointmentDate: NEXT_DATE, appointmentTime: '11:00' }),
      );
      let expired = false;
      let waiting = 0;
      const deadline = Date.now() + 6000;
      while (!(expired && waiting > 0) && Date.now() < deadline) {
        expired = (
          await pool.query(
            `SELECT (appointment_date + appointment_time) <=
                (clock_timestamp() AT TIME ZONE 'Asia/Singapore') + INTERVAL '1 hour' AS expired
         FROM appointments WHERE appointment_id = $1`,
            [id],
          )
        ).rows[0].expired;
        waiting = (
          await pool.query(
            `SELECT count(*)::int AS count FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'
           AND query LIKE '%FROM appointments%'`,
          )
        ).rows[0].count;
        if (!(expired && waiting > 0)) await new Promise((resolve) => setTimeout(resolve, 25));
      }
      expect(expired).toBe(true);
      expect(waiting).toBeGreaterThan(0);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
    expect((await pending).status).toBe(404);
    expect((await patients[0].get('/api/appointments/me')).body[0].status).toBe('BOOKED');
  },
);

test('logout clears the cookie and prevents subsequent access by that browser session', async () => {
  const agent = request.agent(app);
  expect(
    (
      await agent
        .post('/api/auth/login')
        .send({ identifier: fixture.users[0].email, password: PASSWORD })
    ).status,
  ).toBe(200);
  expect((await agent.post('/api/auth/logout')).status).toBe(200);
  expect((await agent.get('/api/appointments/me')).status).toBe(401);
});
