const request = require('supertest');
const app = require('../../src/app');
const {
  pool,
  PASSWORD,
  DATE,
  createFixture,
  removeFixture,
  bookingFor,
} = require('../helpers/qnext.fixtures');
let fixture, patients, admin;
beforeEach(async () => {
  fixture = await createFixture();
  patients = [request.agent(app), request.agent(app)];
  admin = request.agent(app);
  for (const [agent, user] of [
    [patients[0], fixture.users[0]],
    [patients[1], fixture.users[1]],
    [admin, fixture.users[2]],
  ])
    expect(
      (await agent.post('/api/auth/login').send({ identifier: user.email, password: PASSWORD }))
        .status,
    ).toBe(200);
});
afterEach(() => removeFixture(fixture));
afterAll(() => pool.end());
test('history records successful changes only, with ownership and role isolation', async () => {
  const booked = await patients[0].post('/api/appointments').send(bookingFor(fixture, '10:00'));
  expect(booked.status).toBe(201);
  const id = booked.body.appointment.appointmentId;
  expect((await patients[1].get('/api/appointments/' + id + '/history')).status).toBe(404);
  expect((await admin.get('/api/appointments/' + id + '/history')).status).toBe(403);
  expect((await request(app).get('/api/appointments/' + id + '/history')).status).toBe(401);
  expect((await patients[0].get('/api/appointments/0/history')).status).toBe(400);
  const other = await patients[1].post('/api/appointments').send(bookingFor(fixture, '11:00'));
  expect(other.status).toBe(201);
  expect(
    (
      await patients[0]
        .patch('/api/appointments/' + id)
        .send({ appointmentDate: DATE, appointmentTime: '11:00' })
    ).status,
  ).toBe(409);
  expect(
    (await patients[0].get('/api/appointments/' + id + '/history')).body.map((e) => e.eventType),
  ).toEqual(['BOOKED']);
  expect(
    (
      await patients[0]
        .patch('/api/appointments/' + id)
        .send({ appointmentDate: DATE, appointmentTime: '12:00' })
    ).status,
  ).toBe(200);
  expect((await patients[0].post('/api/appointments/' + id + '/cancel')).status).toBe(200);
  const history = await patients[0].get('/api/appointments/' + id + '/history');
  expect(history.headers['cache-control']).toBe('no-store');
  expect(history.body.map((e) => e.eventType)).toEqual(['BOOKED', 'RESCHEDULED', 'CANCELLED']);
  expect(new Date(history.body[1].previousStartsAt).getTime()).toBe(
    new Date(DATE + 'T10:00:00+08:00').getTime(),
  );
});
test('mixed 45 and 15 minute concurrent bookings cannot overlap; adjacent intervals succeed', async () => {
  const short = (
    await pool.query(
      'INSERT INTO services(name,duration_minutes) VALUES ($1,15) RETURNING service_id',
      [fixture.service + ' short'],
    )
  ).rows[0].service_id;
  try {
    await pool.query('UPDATE services SET duration_minutes=45 WHERE service_id=$1', [
      fixture.service,
    ]);
    await pool.query('INSERT INTO doctor_services VALUES($1,$2)', [fixture.doctors[0], short]);
    const results = await Promise.all([
      patients[0].post('/api/appointments').send(bookingFor(fixture, '10:00')),
      patients[1]
        .post('/api/appointments')
        .send({ ...bookingFor(fixture, '10:30'), serviceId: short }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const overlap = await pool.query(
      'SELECT a.appointment_id FROM appointments a JOIN appointments b ON a.appointment_id<b.appointment_id AND a.doctor_id=b.doctor_id AND a.starts_at<b.ends_at AND b.starts_at<a.ends_at WHERE a.doctor_id=$1',
      [fixture.doctors[0]],
    );
    expect(overlap.rows).toHaveLength(0);
    expect(
      (
        await patients[0]
          .post('/api/appointments')
          .send({ ...bookingFor(fixture, '10:45'), serviceId: short })
      ).status,
    ).toBe(201);
  } finally {
    await pool.query('DELETE FROM appointments WHERE service_id=$1', [short]);
    await pool.query('DELETE FROM doctor_services WHERE service_id=$1', [short]);
    await pool.query('DELETE FROM services WHERE service_id=$1', [short]);
  }
});
