const request = require('supertest');
const app = require('../../src/app');
const {
  pool,
  DATE,
  PASSWORD,
  createFixture,
  removeFixture,
  bookingFor,
} = require('../helpers/qnext.fixtures');
const { getBookingWindow } = require('../../src/validators/appointmentWindow');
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
async function nearAppointment(minutes) {
  return (
    await pool.query(
      `INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time,duration_minutes)
    SELECT $1,$2,$3,(start AT TIME ZONE 'Asia/Singapore')::date,(start AT TIME ZONE 'Asia/Singapore')::time,30
    FROM (SELECT clock_timestamp()+$4::int * INTERVAL '1 minute' AS start) value RETURNING appointment_id`,
      [fixture.users[0].id, fixture.service, fixture.doctors[0], minutes],
    )
  ).rows[0].appointment_id;
}
test.each([59, 30, -5])(
  'appointments %i minutes from now cannot be cancelled or rescheduled',
  async (minutes) => {
    const id = await nearAppointment(minutes);
    expect((await patient.post(`/api/appointments/${id}/cancel`)).status).toBe(404);
    expect(
      (
        await patient
          .patch(`/api/appointments/${id}`)
          .send({ appointmentDate: DATE, appointmentTime: '14:00' })
      ).status,
    ).toBe(404);
    expect(
      (await pool.query('SELECT status FROM appointments WHERE appointment_id=$1', [id])).rows[0]
        .status,
    ).toBe('BOOKED');
    expect(
      (
        await patient.get(
          `/api/appointments/availability?serviceId=${fixture.service}&doctorId=${fixture.doctors[0]}&appointmentId=${id}`,
        )
      ).status,
    ).toBe(404);
  },
);
test('changes are allowed more than one hour ahead', async () => {
  const id = await nearAppointment(65);
  expect(
    (
      await patient
        .patch(`/api/appointments/${id}`)
        .send({ appointmentDate: DATE, appointmentTime: '14:00' })
    ).status,
  ).toBe(200);
  expect((await patient.post(`/api/appointments/${id}/cancel`)).status).toBe(200);
});
test('availability uses the four-day window, 15-minute notice and clinic hours even for legacy schedules', async () => {
  const today = getBookingWindow().minDate;
  await pool.query(
    "INSERT INTO doctor_schedules(doctor_id,date,start_time,end_time) VALUES($1,$2,'00:00','23:59')",
    [fixture.doctors[0], today],
  );
  const result = await patient.get(
    `/api/appointments/availability?serviceId=${fixture.service}&doctorId=${fixture.doctors[0]}`,
  );
  expect(result.status).toBe(200);
  expect(result.body.maxDate).toBe(DATE);
  for (const day of result.body.dates)
    for (const slot of day.slots) {
      expect(slot >= '08:00' && slot <= '19:30').toBe(true);
      expect(
        Date.parse(`${day.date}T${slot}:00+08:00`) - Date.parse(result.body.serverNow),
      ).toBeGreaterThanOrEqual(15 * 60000);
    }
});
test.each([
  ['07:45', '12:00'],
  ['08:00', '20:15'],
])(
  'admin cannot create or edit schedules outside clinic hours %s–%s',
  async (start_time, end_time) => {
    const payload = { date: DATE, start_time, end_time };
    expect(
      (
        await admin
          .post('/api/admin/doctor-schedules')
          .send({ doctor_id: fixture.doctors[0], ...payload })
      ).status,
    ).toBe(400);
    const id = (
      await pool.query('SELECT schedule_id FROM doctor_schedules WHERE doctor_id=$1', [
        fixture.doctors[0],
      ])
    ).rows[0].schedule_id;
    expect((await admin.put(`/api/admin/doctor-schedules/${id}`).send(payload)).status).toBe(400);
  },
);
test('booking on the fourth day succeeds; the fifth day is refused', async () => {
  expect((await patient.post('/api/appointments').send(bookingFor(fixture))).status).toBe(201);
  const fifth = new Date(Date.parse(DATE + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  expect(
    (
      await patient
        .post('/api/appointments')
        .send({ ...bookingFor(fixture), appointmentDate: fifth })
    ).status,
  ).toBe(400);
});

test('the immediate next quarter-hour is rejected when less than 15 minutes away', async () => {
  const next = new Date(Math.ceil((Date.now() + 8 * 3600000 + 1) / 900000) * 900000);
  const response = await patient.post('/api/appointments').send({
    ...bookingFor(fixture),
    appointmentDate: next.toISOString().slice(0, 10),
    appointmentTime: next.toISOString().slice(11, 16),
  });
  expect(response.status).toBe(400);
  expect(response.body.details.appointmentDate).toContain('15 minutes');
});
