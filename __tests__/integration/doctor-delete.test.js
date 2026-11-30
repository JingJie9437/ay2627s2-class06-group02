const request = require('supertest');
const app = require('../../src/app');
const {
  pool,
  DATE,
  PASSWORD,
  createFixture,
  resetFixture,
  removeFixture,
  bookingFor,
} = require('../helpers/qnext.fixtures');

let fixture;
let admin;
let patient;
let extras = [];
let sequence = 0;
beforeAll(async () => {
  fixture = await createFixture();
  admin = request.agent(app);
  patient = request.agent(app);
  for (const [agent, user] of [
    [admin, fixture.users[2]],
    [patient, fixture.users[0]],
  ])
    expect(
      (await agent.post('/api/auth/login').send({ identifier: user.email, password: PASSWORD }))
        .status,
    ).toBe(200);
});
beforeEach(() => resetFixture(fixture));
afterEach(async () => {
  await pool.query('DELETE FROM appointments WHERE user_id=ANY($1::int[])', [
    fixture.users.map((user) => user.id),
  ]);
  await pool.query('DELETE FROM doctor_schedules WHERE doctor_id=ANY($1::int[])', [extras]);
  await pool.query('DELETE FROM doctor_services WHERE doctor_id=ANY($1::int[])', [extras]);
  await pool.query('DELETE FROM doctors WHERE doctor_id=ANY($1::int[])', [extras]);
  extras = [];
});
afterAll(async () => {
  await removeFixture(fixture);
  await pool.end();
});

async function createDoctor() {
  const result = await admin.post('/api/admin/doctors').send({
    name: `Delete doctor ${fixture.service}-${sequence++}`,
    specialisation: 'General Practice',
    gender: 'Male',
  });
  expect(result.status).toBe(201);
  const id = result.body.doctor_id;
  extras.push(id);
  expect(
    (await admin.post(`/api/admin/doctors/${id}/services`).send({ service_id: fixture.service }))
      .status,
  ).toBe(201);
  expect(
    (
      await admin
        .post('/api/admin/doctor-schedules')
        .send({ doctor_id: id, date: DATE, start_time: '09:00', end_time: '18:00' })
    ).status,
  ).toBe(201);
  return id;
}

test('only admins can delete doctors and invalid IDs are rejected', async () => {
  const url = `/api/admin/doctors/${fixture.doctors[0]}`;
  expect((await request(app).delete(url)).status).toBe(401);
  expect((await patient.delete(url)).status).toBe(403);
  for (const id of ['bad', '0', '2147483648'])
    expect((await admin.delete(`/api/admin/doctors/${id}`)).status).toBe(400);
  expect(
    (await pool.query('SELECT doctor_id FROM doctors WHERE doctor_id=$1', [fixture.doctors[0]]))
      .rows,
  ).toHaveLength(1);
});

test('deletes an unused doctor, assignments and schedules while retaining clinic services', async () => {
  const id = await createDoctor();
  const deleted = await admin.delete(`/api/admin/doctors/${id}`);
  expect(deleted.status).toBe(200);
  expect(deleted.body).toEqual({ message: 'Doctor deleted successfully.', doctorId: id });
  for (const table of ['doctors', 'doctor_services', 'doctor_schedules'])
    expect(
      (await pool.query(`SELECT doctor_id FROM ${table} WHERE doctor_id=$1`, [id])).rows,
    ).toHaveLength(0);
  expect(
    (await pool.query('SELECT service_id FROM services WHERE service_id=$1', [fixture.service]))
      .rows,
  ).toHaveLength(1);
  expect(
    (await patient.get(`/api/doctors?serviceId=${fixture.service}`)).body.some(
      (doctor) => doctor.doctor_id === id,
    ),
  ).toBe(false);
  expect((await admin.delete(`/api/admin/doctors/${id}`)).status).toBe(404);
});

test('also allows deletion of an inactive unused doctor', async () => {
  const id = await createDoctor();
  expect((await admin.patch(`/api/admin/doctors/${id}`).send({ is_active: false })).status).toBe(
    200,
  );
  expect((await admin.delete(`/api/admin/doctors/${id}`)).status).toBe(200);
});

test.each(['BOOKED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED'])(
  'protects %s appointment history and all related doctor data',
  async (status) => {
    const booked = await patient.post('/api/appointments').send(bookingFor(fixture));
    expect(booked.status).toBe(201);
    const id = booked.body.appointment.appointmentId;
    await pool.query('UPDATE appointments SET status=$1 WHERE appointment_id=$2', [status, id]);
    if (['COMPLETED', 'CANCELLED'].includes(status))
      await pool.query(
        "UPDATE appointments SET appointment_date='2020-01-01' WHERE appointment_id=$1",
        [id],
      );
    const response = await admin.delete(`/api/admin/doctors/${fixture.doctors[0]}`);
    expect(response.status).toBe(409);
    expect(response.body.error).toContain('appointment history');
    for (const table of ['doctors', 'doctor_services', 'doctor_schedules'])
      expect(
        (
          await pool.query(`SELECT doctor_id FROM ${table} WHERE doctor_id=$1`, [
            fixture.doctors[0],
          ])
        ).rows.length,
      ).toBeGreaterThan(0);
    expect(
      (await pool.query('SELECT appointment_id FROM appointments WHERE appointment_id=$1', [id]))
        .rows,
    ).toHaveLength(1);
  },
);

test('a foreign-key dependency rolls back removal of schedules and assignments', async () => {
  const name = `doctor_delete_guard_${fixture.doctors[0]}`;
  await pool.query(`CREATE TABLE ${name} (doctor_id INTEGER REFERENCES doctors(doctor_id))`);
  try {
    await pool.query(`INSERT INTO ${name} VALUES($1)`, [fixture.doctors[0]]);
    const response = await admin.delete(`/api/admin/doctors/${fixture.doctors[0]}`);
    expect(response.status).toBe(409);
    expect(response.body.error).toContain('linked to other records');
    for (const table of ['doctors', 'doctor_services', 'doctor_schedules'])
      expect(
        (
          await pool.query(`SELECT doctor_id FROM ${table} WHERE doctor_id=$1`, [
            fixture.doctors[0],
          ])
        ).rows.length,
      ).toBeGreaterThan(0);
  } finally {
    await pool.query(`DROP TABLE ${name}`);
  }
});

test('a concurrent booking and doctor deletion cannot both succeed', async () => {
  const id = await createDoctor();
  const [deleted, booked] = await Promise.all([
    admin.delete(`/api/admin/doctors/${id}`),
    patient.post('/api/appointments').send({ ...bookingFor(fixture), doctorId: id }),
  ]);
  expect([
    [200, 409],
    [409, 201],
  ]).toContainEqual([deleted.status, booked.status]);
});

test('concurrent assignment and deletion do not leave dangling assignments or produce server errors', async () => {
  const id = await createDoctor();
  await pool.query('DELETE FROM doctor_services WHERE doctor_id=$1', [id]);
  const [deleted, assigned] = await Promise.all([
    admin.delete(`/api/admin/doctors/${id}`),
    admin.post(`/api/admin/doctors/${id}/services`).send({ service_id: fixture.service }),
  ]);
  expect(deleted.status).toBe(200);
  expect([201, 409]).toContain(assigned.status);
  expect(
    (await pool.query('SELECT doctor_id FROM doctor_services WHERE doctor_id=$1', [id])).rows,
  ).toHaveLength(0);
});
