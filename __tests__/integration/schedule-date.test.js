const request = require('supertest');
const app = require('../../src/app');
const { createSchedule, updateSchedule } = require('../../src/models/DoctorSchedule.model');
const { getBookingWindow } = require('../../src/validators/appointmentWindow');
const {
  pool,
  PASSWORD,
  createFixture,
  resetFixture,
  removeFixture,
} = require('../helpers/qnext.fixtures');

let fixture;
let admin;
let scheduleId;
beforeAll(async () => {
  fixture = await createFixture();
  admin = request.agent(app);
  expect(
    (
      await admin
        .post('/api/auth/login')
        .send({ identifier: fixture.users[2].email, password: PASSWORD })
    ).status,
  ).toBe(200);
});
beforeEach(async () => {
  await resetFixture(fixture);
  scheduleId = (
    await pool.query('SELECT schedule_id FROM doctor_schedules WHERE doctor_id=$1', [
      fixture.doctors[0],
    ])
  ).rows[0].schedule_id;
});
afterAll(async () => {
  await removeFixture(fixture);
  await pool.end();
});

test.each(['2000-01-01', '2026-02-30', 'invalid', null])(
  'creating or editing with date %p fails without changing schedules',
  async (date) => {
    const url = `/api/admin/doctor-schedules?doctorId=${fixture.doctors[0]}`;
    const before = (await admin.get(url)).body;
    const payload = { date, start_time: '09:00', end_time: '18:00' };
    expect(
      (
        await admin
          .post('/api/admin/doctor-schedules')
          .send({ ...payload, doctor_id: fixture.doctors[0] })
      ).status,
    ).toBe(400);
    expect(
      (await admin.put(`/api/admin/doctor-schedules/${scheduleId}`).send(payload)).status,
    ).toBe(400);
    expect((await admin.get(url)).body).toEqual(before);
  },
);

test('today and future dates beyond the patient window are allowed on create and edit', async () => {
  const today = getBookingWindow().minDate;
  const created = await admin.post('/api/admin/doctor-schedules').send({
    doctor_id: fixture.doctors[0],
    date: today,
    start_time: '09:00',
    end_time: '18:00',
  });
  expect(created.status).toBe(201);
  expect(
    (
      await admin.put(`/api/admin/doctor-schedules/${created.body.schedule_id}`).send({
        date: '2099-12-17',
        start_time: '09:00',
        end_time: '18:00',
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await admin.put(`/api/admin/doctor-schedules/${created.body.schedule_id}`).send({
        date: today,
        start_time: '09:00',
        end_time: '18:00',
      })
    ).status,
  ).toBe(200);
});

test('past records remain visible and can be moved forward or deleted', async () => {
  await pool.query("UPDATE doctor_schedules SET date='2000-01-01' WHERE schedule_id=$1", [
    scheduleId,
  ]);
  const records = (await admin.get(`/api/admin/doctor-schedules?doctorId=${fixture.doctors[0]}`))
    .body;
  expect(records).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ schedule_id: scheduleId, date: '2000-01-01' }),
    ]),
  );
  expect(
    (
      await admin.put(`/api/admin/doctor-schedules/${scheduleId}`).send({
        date: getBookingWindow().minDate,
        start_time: '09:00',
        end_time: '18:00',
      })
    ).status,
  ).toBe(200);
  await pool.query("UPDATE doctor_schedules SET date='2000-01-01' WHERE schedule_id=$1", [
    scheduleId,
  ]);
  expect((await admin.delete(`/api/admin/doctor-schedules/${scheduleId}`)).status).toBe(200);
});

test('the transaction rechecks the date before writing and rolls back if midnight has passed', async () => {
  const today = getBookingWindow().minDate;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(`${today}T16:00:00Z`));
  try {
    await expect(createSchedule(fixture.doctors[0], today, '09:00', '18:00')).rejects.toMatchObject(
      { status: 400 },
    );
    await expect(updateSchedule(scheduleId, today, '09:00', '18:00')).rejects.toMatchObject({
      status: 400,
    });
  } finally {
    clock.mockRestore();
  }
  const records = (await admin.get(`/api/admin/doctor-schedules?doctorId=${fixture.doctors[0]}`))
    .body;
  expect(records).toHaveLength(1);
  expect(records[0].date).toBe(getBookingWindow().maxDate);
});
