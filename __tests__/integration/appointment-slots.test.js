const request = require('supertest');
const app = require('../../src/app');
const { createAppointment } = require('../../src/models/AppointmentBooking.model');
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
let patient;
let other;
let admin;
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
  [patient, other, admin] = agents;
});
beforeEach(() => resetFixture(fixture));
afterAll(async () => {
  await removeFixture(fixture);
  await pool.end();
});
const url = (doctor = fixture.doctors[0]) =>
  `/api/appointments/availability?serviceId=${fixture.service}&doctorId=${doctor}`;
const times = (body) => body.dates.find((day) => day.date === DATE)?.slots || [];

test('availability requires a patient session and valid database IDs', async () => {
  expect((await request(app).get(url())).status).toBe(401);
  expect((await admin.get(url())).status).toBe(403);
  expect(
    (await patient.get('/api/appointments/availability?serviceId=bad&doctorId=1')).status,
  ).toBe(400);
  expect(
    (await patient.get('/api/appointments/availability?serviceId=1&doctorId=2147483648')).status,
  ).toBe(400);
});

test('returns available quarter-hours inside the four-day window and fits the full duration', async () => {
  const response = await patient.get(url());
  expect(response.status).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.body.intervalMinutes).toBe(15);
  expect(response.body.maxDate).toBe(DATE);
  expect(times(response.body)).toContain('08:00');
  expect(times(response.body).at(-1)).toBe('17:30');
  expect(times(response.body)).not.toContain('17:45');
  for (const day of response.body.dates) {
    expect(day.date >= response.body.minDate && day.date <= response.body.maxDate).toBe(true);
    for (const time of day.slots) expect(Number(time.slice(3)) % 15).toBe(0);
  }
});

test('rounds unusual opening hours to the next quarter-hour and deduplicates overlapping schedules', async () => {
  await pool.query(
    "UPDATE doctor_schedules SET start_time='09:07',end_time='12:00' WHERE doctor_id=$1",
    [fixture.doctors[0]],
  );
  await pool.query(
    "INSERT INTO doctor_schedules(doctor_id,date,start_time,end_time) VALUES($1,$2,'10:00','12:00')",
    [fixture.doctors[0], DATE],
  );
  const slots = times((await patient.get(url())).body);
  expect(slots[0]).toBe('09:15');
  expect(slots.at(-1)).toBe('11:30');
  expect(new Set(slots).size).toBe(slots.length);
});

test('removes occupied intervals and restores them after cancellation', async () => {
  const booking = await other.post('/api/appointments').send(bookingFor(fixture));
  expect(booking.status).toBe(201);
  const occupied = times((await patient.get(url())).body);
  for (const slot of ['09:45', '10:00', '10:15']) expect(occupied).not.toContain(slot);
  expect(occupied).toContain('10:30');
  expect(
    (await other.post(`/api/appointments/${booking.body.appointment.appointmentId}/cancel`)).status,
  ).toBe(200);
  expect(times((await patient.get(url())).body)).toContain('10:00');
});

test("also hides the same patient's overlapping appointment with another doctor", async () => {
  expect((await patient.post('/api/appointments').send(bookingFor(fixture))).status).toBe(201);
  expect(times((await patient.get(url(fixture.doctors[1]))).body)).not.toContain('10:15');
  expect(times((await other.get(url(fixture.doctors[1]))).body)).toContain('10:15');
});

test('uses booked duration snapshots after service edits', async () => {
  expect((await other.post('/api/appointments').send(bookingFor(fixture))).status).toBe(201);
  await pool.query('UPDATE services SET duration_minutes=15 WHERE service_id=$1', [
    fixture.service,
  ]);
  expect(times((await patient.get(url())).body)).not.toContain('10:15');
  expect(times((await patient.get(url())).body)).toContain('10:30');
});

test('unassigned or inactive doctors are unavailable', async () => {
  await pool.query('DELETE FROM doctor_services WHERE doctor_id=$1', [fixture.doctors[0]]);
  expect((await patient.get(url())).status).toBe(409);
});

test('no schedules inside the booking window produces an empty availability result', async () => {
  await pool.query('UPDATE doctor_schedules SET date=date+5 WHERE doctor_id=$1', [
    fixture.doctors[0],
  ]);
  expect((await patient.get(url())).body.dates).toEqual([]);
});

test('expired start times are never returned', async () => {
  const response = await patient.get(url());
  for (const day of response.body.dates)
    for (const time of day.slots)
      expect(Date.parse(`${day.date}T${time}:00+08:00`)).toBeGreaterThan(
        Date.parse(response.body.serverNow),
      );
});

test('the API refuses days beyond the booking window and non-quarter-hour times', async () => {
  const outsideWindow = new Date(Date.parse(DATE + 'T00:00:00Z') + 86400000)
    .toISOString()
    .slice(0, 10);
  expect(
    (
      await patient
        .post('/api/appointments')
        .send({ ...bookingFor(fixture), appointmentDate: outsideWindow })
    ).status,
  ).toBe(400);
  expect((await patient.post('/api/appointments').send(bookingFor(fixture, '10:41'))).status).toBe(
    400,
  );
});

test('transaction checks also reject non-quarter-hour direct model calls', async () => {
  await expect(
    createAppointment(fixture.users[0].id, bookingFor(fixture, '10:01')),
  ).rejects.toMatchObject({ status: 400 });
  expect((await patient.get('/api/appointments/me')).body).toEqual([]);
});

test('admins can save gender and older edit payloads preserve it', async () => {
  const id = fixture.doctors[0];
  const doctor = (await admin.get('/api/admin/doctors')).body.find((d) => d.doctor_id === id);
  expect(
    (
      await admin
        .patch(`/api/admin/doctors/${id}`)
        .send({ name: doctor.name, specialisation: doctor.specialisation, gender: 'Female' })
    ).status,
  ).toBe(200);
  expect(
    (
      await admin
        .patch(`/api/admin/doctors/${id}`)
        .send({ name: doctor.name, specialisation: doctor.specialisation })
    ).body.gender,
  ).toBe('Female');
  expect(
    (await patient.get(`/api/doctors?serviceId=${fixture.service}`)).body.find(
      (d) => d.doctor_id === id,
    ).gender,
  ).toBe('Female');
  expect(
    (
      await admin
        .patch(`/api/admin/doctors/${id}`)
        .send({ name: doctor.name, specialisation: doctor.specialisation, gender: 'other' })
    ).status,
  ).toBe(400);
});

test.each([
  [15, ['13:30'], '13:45'],
  [30, ['13:30', '13:45'], '14:00'],
  [45, ['13:30', '13:45', '14:00'], '14:15'],
])(
  '%i-minute visits reserve every occupied block and leave the exact end free',
  async (duration, occupied, end) => {
    await pool.query('UPDATE services SET duration_minutes=$1 WHERE service_id=$2', [
      duration,
      fixture.service,
    ]);
    const booked = await other.post('/api/appointments').send(bookingFor(fixture, '13:30'));
    expect(booked.status).toBe(201);
    const appointment = booked.body.appointment;
    expect(Date.parse(appointment.endsAt) - Date.parse(appointment.startsAt)).toBe(
      duration * 60000,
    );
    const available = times((await patient.get(url())).body);
    for (const time of occupied) {
      expect(available).not.toContain(time);
      expect((await patient.post('/api/appointments').send(bookingFor(fixture, time))).status).toBe(
        409,
      );
    }
    expect(available).toContain(end);
    const boundary = await patient.post('/api/appointments').send(bookingFor(fixture, end));
    expect(boundary.status).toBe(201);
    expect(boundary.body.appointment.startsAt).toBe(appointment.endsAt);
    expect((await other.post(`/api/appointments/${appointment.appointmentId}/cancel`)).status).toBe(
      200,
    );
    expect(times((await other.get(url())).body)).toContain('13:30');
  },
);

test('a 30-minute visit blocks 15-minute services for the same doctor but not another doctor', async () => {
  const booked = await other.post('/api/appointments').send(bookingFor(fixture, '13:30'));
  expect(booked.status).toBe(201);
  let shortService;
  try {
    shortService = (
      await pool.query(
        'INSERT INTO services(name,duration_minutes) VALUES($1,15) RETURNING service_id',
        [`Short visit ${fixture.service}`],
      )
    ).rows[0].service_id;
    for (const doctor of fixture.doctors)
      await pool.query('INSERT INTO doctor_services VALUES($1,$2)', [doctor, shortService]);
    const preview = await patient.get(
      `/api/appointments/availability?serviceId=${shortService}&doctorId=${fixture.doctors[0]}`,
    );
    expect(times(preview.body)).not.toContain('13:30');
    expect(times(preview.body)).not.toContain('13:45');
    expect(times(preview.body)).toContain('14:00');
    expect(
      (
        await patient
          .post('/api/appointments')
          .send({ ...bookingFor(fixture, '13:45'), serviceId: shortService })
      ).status,
    ).toBe(409);
    expect(times((await patient.get(url(fixture.doctors[1]))).body)).toContain('13:45');
  } finally {
    if (shortService) {
      await pool.query('DELETE FROM doctor_services WHERE service_id=$1', [shortService]);
      await pool.query('DELETE FROM services WHERE service_id=$1', [shortService]);
    }
  }
});

test('rescheduling releases all old blocks and reserves the new duration', async () => {
  await pool.query('UPDATE services SET duration_minutes=45 WHERE service_id=$1', [
    fixture.service,
  ]);
  const booked = await other.post('/api/appointments').send(bookingFor(fixture, '13:30'));
  expect(booked.status).toBe(201);
  const moved = await other
    .patch(`/api/appointments/${booked.body.appointment.appointmentId}`)
    .send({ appointmentDate: DATE, appointmentTime: '15:00' });
  expect(moved.status).toBe(200);
  const available = times((await patient.get(url())).body);
  for (const time of ['13:30', '13:45', '14:00']) expect(available).toContain(time);
  for (const time of ['15:00', '15:15', '15:30']) expect(available).not.toContain(time);
  expect(available).toContain('15:45');
});

test('simultaneous requests for overlapping blocks produce only one booking', async () => {
  const responses = await Promise.all([
    patient.post('/api/appointments').send(bookingFor(fixture, '13:30')),
    other.post('/api/appointments').send(bookingFor(fixture, '13:45')),
  ]);
  expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
  expect(
    (
      await pool.query(
        "SELECT appointment_id FROM appointments WHERE doctor_id=$1 AND status='BOOKED'",
        [fixture.doctors[0]],
      )
    ).rows,
  ).toHaveLength(1);
});

test('rescheduling availability excludes only the owned appointment being moved', async () => {
  const booked = await patient.post('/api/appointments').send(bookingFor(fixture, '13:30'));
  expect(booked.status).toBe(201);
  const id = booked.body.appointment.appointmentId;
  expect(times((await patient.get(url())).body)).not.toContain('13:30');
  const own = await patient.get(url() + `&appointmentId=${id}`);
  expect(own.status).toBe(200);
  expect(times(own.body)).toContain('13:30');
  expect((await other.get(url() + `&appointmentId=${id}`)).status).toBe(404);
  expect((await patient.get(url(fixture.doctors[1]) + `&appointmentId=${id}`)).status).toBe(404);
  expect((await patient.get(url() + '&appointmentId=invalid')).status).toBe(400);
  expect((await patient.post(`/api/appointments/${id}/cancel`)).status).toBe(200);
  expect((await patient.get(url() + `&appointmentId=${id}`)).status).toBe(404);
});
