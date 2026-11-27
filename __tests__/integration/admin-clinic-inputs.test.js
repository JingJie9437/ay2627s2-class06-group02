const request = require('supertest');
const app = require('../../src/app');
const { pool, PASSWORD, createFixture, removeFixture } = require('../helpers/qnext.fixtures');

let fixture;
let admin;
let patient;
let doctors = [];
let services = [];
beforeAll(async () => {
  fixture = await createFixture();
  admin = request.agent(app);
  patient = request.agent(app);
  for (const [agent, user] of [
    [admin, fixture.users[2]],
    [patient, fixture.users[0]],
  ]) {
    expect(
      (await agent.post('/api/auth/login').send({ identifier: user.email, password: PASSWORD }))
        .status,
    ).toBe(200);
  }
});
afterEach(async () => {
  await pool.query(
    'DELETE FROM doctor_services WHERE doctor_id=ANY($1::int[]) OR service_id=ANY($2::int[])',
    [doctors, services],
  );
  await pool.query('DELETE FROM doctors WHERE doctor_id=ANY($1::int[])', [doctors]);
  await pool.query('DELETE FROM services WHERE service_id=ANY($1::int[])', [services]);
  doctors = [];
  services = [];
});
afterAll(async () => {
  await removeFixture(fixture);
  await pool.end();
});

test.each(['Male', 'Female'])(
  'new doctor gender %s persists and is returned to patient booking',
  async (gender) => {
    const created = await admin.post('/api/admin/doctors').send({
      name: `Dr ${gender} ${fixture.service}`,
      specialisation: 'General Practice',
      gender,
    });
    expect(created.status).toBe(201);
    doctors.push(created.body.doctor_id);
    expect(created.body.gender).toBe(gender);
    expect(
      (
        await admin
          .post(`/api/admin/doctors/${created.body.doctor_id}/services`)
          .send({ service_id: fixture.service })
      ).status,
    ).toBe(201);
    const options = (await patient.get(`/api/doctors?serviceId=${fixture.service}`)).body;
    expect(options.find((doctor) => doctor.doctor_id === created.body.doctor_id).gender).toBe(
      gender,
    );
    const edited = await admin
      .patch(`/api/admin/doctors/${created.body.doctor_id}`)
      .send({ name: created.body.name, specialisation: 'Family Medicine' });
    expect(edited.body.gender).toBe(gender);
  },
);

test('a doctor cannot be given an unsupported gender value', async () => {
  expect(
    (
      await admin
        .post('/api/admin/doctors')
        .send({ name: 'Invalid gender', specialisation: 'General Practice', gender: 'Other' })
    ).status,
  ).toBe(400);
});

test.each([15, 30, 45, 60])(
  'service duration %i minutes is accepted on creation and edit',
  async (duration) => {
    const created = await admin
      .post('/api/admin/services')
      .send({ name: `Block service ${duration} ${fixture.service}`, duration_minutes: duration });
    expect(created.status).toBe(201);
    services.push(created.body.service_id);
    expect(created.body.duration_minutes).toBe(duration);
    const nextDuration = duration === 60 ? 15 : duration + 15;
    const edited = await admin
      .patch(`/api/admin/services/${created.body.service_id}`)
      .send({ name: created.body.name, duration_minutes: nextDuration });
    expect(edited.status).toBe(200);
    expect(edited.body.duration_minutes).toBe(nextDuration);
  },
);

test.each([0, -15, 10, 17, 20, 22.5, '30', 61, 75, 90, 2147483648])(
  'service duration %p is rejected by both write endpoints without changing the record',
  async (duration) => {
    expect(
      (
        await admin
          .post('/api/admin/services')
          .send({ name: `Invalid block ${fixture.service}`, duration_minutes: duration })
      ).status,
    ).toBe(400);
    const before = (
      await pool.query('SELECT name,duration_minutes FROM services WHERE service_id=$1', [
        fixture.service,
      ])
    ).rows[0];
    expect(
      (
        await admin
          .patch(`/api/admin/services/${fixture.service}`)
          .send({ name: 'Must not be saved', duration_minutes: duration })
      ).status,
    ).toBe(400);
    expect(
      (
        await pool.query('SELECT name,duration_minutes FROM services WHERE service_id=$1', [
          fixture.service,
        ])
      ).rows[0],
    ).toEqual(before);
  },
);

test.each([undefined, null, ''])('a new doctor cannot omit gender or submit %p', async (gender) => {
  const name = `Missing gender ${fixture.service} ${String(gender)}`;
  const response = await admin
    .post('/api/admin/doctors')
    .send({ name, specialisation: 'General Practice', gender });
  if (response.status === 201) doctors.push(response.body.doctor_id);
  expect(response.status).toBe(400);
  expect(response.body.error).toContain('Select Male or Female');
  expect(
    (await pool.query('SELECT doctor_id FROM doctors WHERE name=$1', [name])).rows,
  ).toHaveLength(0);
});

test.each([null, ''])('a recorded doctor gender cannot be cleared to %p', async (gender) => {
  const before = (
    await pool.query('SELECT * FROM doctors WHERE doctor_id=$1', [fixture.doctors[0]])
  ).rows[0];
  const response = await admin
    .patch(`/api/admin/doctors/${before.doctor_id}`)
    .send({ name: before.name, specialisation: before.specialisation, gender });
  expect(response.status).toBe(400);
  expect(
    (await pool.query('SELECT gender FROM doctors WHERE doctor_id=$1', [before.doctor_id])).rows[0]
      .gender,
  ).toBe(before.gender);
});
