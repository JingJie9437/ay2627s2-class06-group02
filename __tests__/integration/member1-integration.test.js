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

jest.setTimeout(15000);
let fixture;
let admin;
let patient;
let otherPatient;
let extraServices = [];
let extraDoctors = [];

beforeAll(async () => {
  fixture = await createFixture();
  const agents = [];
  for (const user of fixture.users) {
    const agent = request.agent(app);
    expect(
      (await agent.post('/api/auth/login').send({ identifier: user.email, password: PASSWORD }))
        .status,
    ).toBe(200);
    agents.push(agent);
  }
  [patient, otherPatient, admin] = agents;
});

beforeEach(async () => resetFixture(fixture));
afterEach(async () => {
  await pool.query('DELETE FROM appointments WHERE user_id = ANY($1::int[])', [
    fixture.users.map((u) => u.id),
  ]);
  await pool.query('DELETE FROM doctor_schedules WHERE doctor_id = ANY($1::int[])', [extraDoctors]);
  await pool.query(
    'DELETE FROM doctor_services WHERE doctor_id = ANY($1::int[]) OR service_id = ANY($2::int[])',
    [extraDoctors, extraServices],
  );
  await pool.query('DELETE FROM doctors WHERE doctor_id = ANY($1::int[])', [extraDoctors]);
  await pool.query('DELETE FROM services WHERE service_id = ANY($1::int[])', [extraServices]);
  extraDoctors = [];
  extraServices = [];
});
afterAll(async () => {
  await removeFixture(fixture);
  await pool.end();
});

async function book(time = '10:00', actor = patient) {
  const response = await actor.post('/api/appointments').send(bookingFor(fixture, time));
  expect(response.status).toBe(201);
  return response.body.appointment;
}

async function scheduleId() {
  return (
    await pool.query(
      'SELECT schedule_id FROM doctor_schedules WHERE doctor_id = $1 AND date = $2',
      [fixture.doctors[0], DATE],
    )
  ).rows[0].schedule_id;
}

test('Member 1 creates the catalog and working hours used by Member 2 booking and management', async () => {
  const name = `Member 1 consultation ${fixture.service}`;
  const serviceResponse = await admin
    .post('/api/admin/services')
    .send({ name, description: 'Integration test', duration_minutes: 45 });
  expect(serviceResponse.status).toBe(201);
  const service = serviceResponse.body;
  extraServices.push(service.service_id);
  const doctorResponse = await admin
    .post('/api/admin/doctors')
    .send({ name: 'Dr Integration', specialisation: 'General Practice', gender: 'Male' });
  expect(doctorResponse.status).toBe(201);
  const doctor = doctorResponse.body;
  extraDoctors.push(doctor.doctor_id);
  expect(
    (
      await admin
        .post(`/api/admin/doctors/${doctor.doctor_id}/services`)
        .send({ service_id: service.service_id })
    ).status,
  ).toBe(201);
  const schedule = await admin
    .post('/api/admin/doctor-schedules')
    .send({ doctor_id: doctor.doctor_id, date: DATE, start_time: '09:00', end_time: '17:00' });
  expect(schedule.status).toBe(201);
  expect((await patient.get('/api/services')).body).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ service_id: service.service_id, name, duration_minutes: 45 }),
    ]),
  );
  expect((await patient.get('/api/doctors').query({ serviceId: service.service_id })).body).toEqual(
    expect.arrayContaining([expect.objectContaining({ doctor_id: doctor.doctor_id })]),
  );
  const booking = await patient.post('/api/appointments').send({
    serviceId: service.service_id,
    doctorId: doctor.doctor_id,
    appointmentDate: DATE,
    appointmentTime: '10:00',
  });
  expect(booking.status).toBe(201);
  const id = booking.body.appointment.appointmentId;
  expect(booking.body.appointment).toMatchObject({
    startsAt: `${DATE}T02:00:00.000Z`,
    endsAt: `${DATE}T02:45:00.000Z`,
    durationMinutes: 45,
  });
  const record = (await patient.get('/api/appointments/me')).body[0];
  expect(record).toMatchObject({
    serviceName: name,
    doctorName: 'Dr Integration',
    serviceId: service.service_id,
    doctorId: doctor.doctor_id,
  });
  expect(
    (await admin.patch(`/api/admin/services/${service.service_id}`).send({ is_active: false }))
      .status,
  ).toBe(409);
  expect(
    (await admin.patch(`/api/admin/doctors/${doctor.doctor_id}`).send({ is_active: false })).status,
  ).toBe(409);
  expect(
    (await admin.delete(`/api/admin/doctor-schedules/${schedule.body.schedule_id}`)).status,
  ).toBe(409);
  const moved = await patient
    .patch(`/api/appointments/${id}`)
    .send({ appointmentDate: DATE, appointmentTime: '11:00' });
  expect(moved.status).toBe(200);
  expect(moved.body.appointment.startsAt).toBe(`${DATE}T03:00:00.000Z`);
  expect((await patient.post(`/api/appointments/${id}/cancel`)).status).toBe(200);
  expect(
    (await admin.delete(`/api/admin/doctor-schedules/${schedule.body.schedule_id}`)).status,
  ).toBe(200);
  expect(
    (await admin.patch(`/api/admin/services/${service.service_id}`).send({ is_active: false }))
      .status,
  ).toBe(200);
  expect(
    (await admin.patch(`/api/admin/doctors/${doctor.doctor_id}`).send({ is_active: false })).status,
  ).toBe(200);
});

test('shared starts_at and ends_at stay synchronized with patient dates and stored durations', async () => {
  const appointment = await book();
  expect(appointment).toMatchObject({
    startsAt: `${DATE}T02:00:00.000Z`,
    endsAt: `${DATE}T02:30:00.000Z`,
  });
  expect(
    (
      await admin
        .patch(`/api/admin/services/${fixture.service}`)
        .send({ name: `Edited service ${fixture.service}`, duration_minutes: 15 })
    ).status,
  ).toBe(200);
  const row = (
    await pool.query(
      'SELECT starts_at,ends_at,appointment_date::text,appointment_time::text FROM appointments WHERE appointment_id = $1',
      [appointment.appointmentId],
    )
  ).rows[0];
  expect(row.starts_at.toISOString()).toBe(appointment.startsAt);
  expect(row.ends_at.toISOString()).toBe(appointment.endsAt);
  expect(row.appointment_date).toBe(DATE);
  expect(row.appointment_time).toBe('10:00:00');
  expect(
    (await otherPatient.post('/api/appointments').send(bookingFor(fixture, '10:15'))).status,
  ).toBe(409);
});

test('patient history displays the names maintained by Member 1', async () => {
  await book();
  const serviceName = `Renamed consultation ${fixture.service}`;
  expect(
    (
      await admin
        .patch(`/api/admin/services/${fixture.service}`)
        .send({ name: serviceName, duration_minutes: 30 })
    ).status,
  ).toBe(200);
  expect(
    (
      await admin
        .patch(`/api/admin/doctors/${fixture.doctors[0]}`)
        .send({ name: 'Dr Renamed', specialisation: 'General Practice' })
    ).status,
  ).toBe(200);
  expect((await patient.get('/api/appointments/me')).body[0]).toMatchObject({
    serviceName,
    doctorName: 'Dr Renamed',
  });
});

test.each(['BOOKED', 'CHECKED_IN'])(
  'Member 1 cannot deactivate a service or doctor with a %s appointment',
  async (status) => {
    const appointment = await book();
    await pool.query('UPDATE appointments SET status = $1 WHERE appointment_id = $2', [
      status,
      appointment.appointmentId,
    ]);
    expect(
      (await admin.patch(`/api/admin/services/${fixture.service}`).send({ is_active: false }))
        .status,
    ).toBe(409);
    expect(
      (await admin.patch(`/api/admin/doctors/${fixture.doctors[0]}`).send({ is_active: false }))
        .status,
    ).toBe(409);
  },
);

test('an ongoing checked-in appointment protects its service and doctor', async () => {
  const appointment = await book();
  await pool.query(
    `WITH t AS (SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore') - INTERVAL '10 minutes' AS start)
    UPDATE appointments SET appointment_date=t.start::date,appointment_time=t.start::time,status='CHECKED_IN'
    FROM t WHERE appointment_id=$1`,
    [appointment.appointmentId],
  );
  expect(
    (await admin.patch(`/api/admin/services/${fixture.service}`).send({ is_active: false })).status,
  ).toBe(409);
  expect(
    (await admin.patch(`/api/admin/doctors/${fixture.doctors[0]}`).send({ is_active: false }))
      .status,
  ).toBe(409);
});

test('cancellation releases Member 1 deactivation guards and removes inactive booking options', async () => {
  const appointment = await book();
  expect((await patient.post(`/api/appointments/${appointment.appointmentId}/cancel`)).status).toBe(
    200,
  );
  expect(
    (await admin.patch(`/api/admin/services/${fixture.service}`).send({ is_active: false })).status,
  ).toBe(200);
  expect(
    (await admin.patch(`/api/admin/doctors/${fixture.doctors[0]}`).send({ is_active: false }))
      .status,
  ).toBe(200);
  expect(
    (await patient.get('/api/services')).body.some((s) => s.service_id === fixture.service),
  ).toBe(false);
  expect((await patient.get('/api/doctors').query({ serviceId: fixture.service })).body).toEqual(
    [],
  );
});

test('working hours cannot shrink through an existing appointment', async () => {
  await book();
  const id = await scheduleId();
  const response = await admin
    .put(`/api/admin/doctor-schedules/${id}`)
    .send({ date: DATE, start_time: '08:00', end_time: '10:15' });
  expect(response.status).toBe(409);
  expect(response.body.error).toContain('existing appointments');
  expect(
    (await pool.query('SELECT end_time::text FROM doctor_schedules WHERE schedule_id=$1', [id]))
      .rows[0].end_time,
  ).toBe('18:00:00');
});

test('working periods containing appointments cannot move to a different date', async () => {
  await book();
  const response = await admin
    .put(`/api/admin/doctor-schedules/${await scheduleId()}`)
    .send({ date: '2099-12-17', start_time: '08:00', end_time: '18:00' });
  expect(response.status).toBe(409);
  expect(response.body.error).toContain('existing appointments');
});

test('working hours can expand while keeping all existing appointments covered', async () => {
  await book();
  expect(
    (
      await admin
        .put(`/api/admin/doctor-schedules/${await scheduleId()}`)
        .send({ date: DATE, start_time: '08:00', end_time: '19:00' })
    ).status,
  ).toBe(200);
  expect(
    (await otherPatient.post('/api/appointments').send(bookingFor(fixture, '18:15'))).status,
  ).toBe(201);
});

test('schedule deletion uses the booked duration even after the service duration changes', async () => {
  await book();
  expect(
    (
      await admin
        .patch(`/api/admin/services/${fixture.service}`)
        .send({ name: `Shorter service ${fixture.service}`, duration_minutes: 15 })
    ).status,
  ).toBe(200);
  const id = (
    await pool.query(
      "INSERT INTO doctor_schedules(doctor_id,date,start_time,end_time)VALUES($1,$2,'10:15','11:00') RETURNING schedule_id",
      [fixture.doctors[0], DATE],
    )
  ).rows[0].schedule_id;
  expect((await admin.delete(`/api/admin/doctor-schedules/${id}`)).status).toBe(409);
});

test('an empty working period can be removed and a missing period returns 404', async () => {
  const id = await scheduleId();
  expect((await admin.delete(`/api/admin/doctor-schedules/${id}`)).status).toBe(200);
  expect((await admin.delete(`/api/admin/doctor-schedules/${id}`)).status).toBe(404);
});

test('simultaneous working-hour edits and bookings cannot strand an appointment outside hours', async () => {
  const id = await scheduleId();
  const responses = await Promise.all([
    admin
      .put(`/api/admin/doctor-schedules/${id}`)
      .send({ date: DATE, start_time: '08:00', end_time: '10:15' }),
    patient.post('/api/appointments').send(bookingFor(fixture)),
  ]);
  expect(responses.filter((r) => [200, 201].includes(r.status))).toHaveLength(1);
  expect(responses.some((r) => r.status === 409)).toBe(true);
});

test('simultaneous schedule deletion and booking cannot strand an appointment', async () => {
  const id = await scheduleId();
  const [deletion, booking] = await Promise.all([
    admin.delete(`/api/admin/doctor-schedules/${id}`),
    patient.post('/api/appointments').send(bookingFor(fixture)),
  ]);

  const {
    rows: [state],
  } = await pool.query(
    `SELECT EXISTS (SELECT 1 FROM doctor_schedules WHERE schedule_id = $1) AS schedule_exists,
            EXISTS (SELECT 1 FROM appointments WHERE user_id = $2) AS appointment_exists`,
    [id, fixture.users[0].id],
  );

  if (booking.status === 201) {
    expect(deletion.status).toBe(409);
    expect(state).toEqual({ schedule_exists: true, appointment_exists: true });
  } else {
    expect(booking.status).toBe(409);
    expect(deletion.status).toBe(200);
    expect(state).toEqual({ schedule_exists: false, appointment_exists: false });
  }
});

test.each(['doctors', 'services'])(
  'simultaneous %s deactivation and booking cannot leave an inactive reservation',
  async (resource) => {
    const id = resource === 'doctors' ? fixture.doctors[0] : fixture.service;
    const responses = await Promise.all([
      admin.patch(`/api/admin/${resource}/${id}`).send({ is_active: false }),
      patient.post('/api/appointments').send(bookingFor(fixture)),
    ]);
    expect(responses.filter((r) => [200, 201].includes(r.status))).toHaveLength(1);
    expect(responses.some((r) => r.status === 409)).toBe(true);
  },
);

test.each([
  ['post', '/api/admin/services', undefined],
  ['post', '/api/admin/services', { name: 'Too large', duration_minutes: 2147483648 }],
  ['post', '/api/admin/services', { name: 'Wrong naming', durationMinutes: 30 }],
  ['get', '/api/doctors?serviceId=2147483648', undefined],
  ['get', '/api/admin/doctor-schedules?doctorId=2147483648', undefined],
  ['patch', '/api/admin/doctors/2147483648', { name: 'Invalid ID', specialisation: 'General' }],
  [
    'post',
    '/api/admin/doctor-schedules',
    { doctor_id: 2147483648, date: DATE, start_time: '09:00', end_time: '17:00' },
  ],
  [
    'put',
    '/api/admin/doctor-schedules/2147483648',
    { date: DATE, start_time: '09:00', end_time: '17:00' },
  ],
  ['patch', '/api/admin/services/2147483648', { name: 'Invalid ID', duration_minutes: 30 }],
])('rejects invalid database values for %s %s with 400', async (method, url, body) => {
  expect((await admin[method](url).send(body)).status).toBe(400);
});

test('a service assignment accepts Member 1 service_id and validates its database range', async () => {
  expect(
    (
      await admin
        .post(`/api/admin/doctors/${fixture.doctors[0]}/services`)
        .send({ service_id: 2147483648 })
    ).status,
  ).toBe(400);
  expect(
    (
      await admin
        .post(`/api/admin/doctors/${fixture.doctors[0]}/services`)
        .send({ serviceId: fixture.service })
    ).status,
  ).toBe(400);
});
