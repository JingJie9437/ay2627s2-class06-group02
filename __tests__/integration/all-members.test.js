const request = require('supertest');
const app = require('../../src/app');
const { notifyEvent } = require('../../src/services/notification.service');
const {
  pool,
  PASSWORD,
  DATE,
  createFixture,
  removeFixture,
  bookingFor,
} = require('../helpers/qnext.fixtures');
let fixture, patient, admin;
beforeEach(async () => {
  fixture = await createFixture();
  patient = request.agent(app);
  admin = request.agent(app);
  for (const [agent, user] of [
    [patient, fixture.users[0]],
    [admin, fixture.users[2]],
  ])
    await agent
      .post('/api/auth/login')
      .send({ identifier: user.email, password: PASSWORD })
      .expect(200);
});
afterEach(() => removeFixture(fixture));
afterAll(() => pool.end());
async function legacy(f = fixture) {
  return (
    await pool.query(
      "INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time,duration_minutes) VALUES($1,$2,$3,(clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date,'00:00',30) RETURNING appointment_id",
      [f.users[0].id, f.service, f.doctors[0]],
    )
  ).rows[0].appointment_id;
}
test('booking rescheduling and cancellation produce private preference-aware notifications', async () => {
  const booked = await patient.post('/api/appointments').send(bookingFor(fixture)).expect(201);
  const id = booked.body.appointment.appointmentId;
  await patient
    .patch('/api/appointments/' + id)
    .send({ appointmentDate: DATE, appointmentTime: '11:00' })
    .expect(200);
  await patient.post('/api/appointments/' + id + '/cancel').expect(200);
  const inbox = await patient.get('/api/notifications').expect(200);
  expect(inbox.body.notifications.map((n) => n.type).sort()).toEqual([
    'appointment.booked',
    'appointment.cancelled',
    'appointment.rescheduled',
  ]);
  expect(inbox.body.unreadCount).toBe(3);
  await patient.post('/api/appointments/' + id + '/cancel').expect(404);
  expect((await patient.get('/api/notifications')).body.unreadCount).toBe(3);
  await patient
    .patch('/api/notifications/preferences')
    .send({ appointmentAlerts: false })
    .expect(200);
  await patient.post('/api/appointments').send(bookingFor(fixture, '12:00')).expect(201);
  expect((await patient.get('/api/notifications')).body.unreadCount).toBe(3);
  await patient.patch('/api/notifications/2147483648/read').expect(400);
  await admin.get('/api/notifications').expect(403);
});
test('concurrent legacy check-ins allocate exactly one ticket and queue called produces one alert', async () => {
  const id = await legacy();
  const results = await Promise.all([
    admin.post('/api/admin/appointments/' + id + '/check-in'),
    admin.post('/api/admin/appointments/' + id + '/check-in'),
  ]);
  expect(results.map((r) => r.status)).toEqual([200, 200]);
  const ticket = results[0].body.ticket;
  expect(results[1].body.ticket.ticket_id).toBe(ticket.ticket_id);
  expect(
    (await pool.query('SELECT * FROM queue_tickets WHERE appointment_id=$1', [id])).rows,
  ).toHaveLength(1);
  const calls = await Promise.all([
    admin
      .post('/api/admin/queue/call-next')
      .send({ serviceId: fixture.service, ticketId: ticket.ticket_id, roomNumber: 1 }),
    admin
      .post('/api/admin/queue/call-next')
      .send({ serviceId: fixture.service, ticketId: ticket.ticket_id, roomNumber: 1 }),
  ]);
  expect(calls.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await patient.get('/api/notifications')).body.notifications.map((n) => n.type)).toEqual([
    'queue.called',
  ]);
});
test('two services racing for one room admit one patient, then reuse the room after completion', async () => {
  const other = await createFixture();
  try {
    const tickets = await Promise.all(
      [fixture, other].map(async (f) => {
        const id = await legacy(f);
        const checked = await admin.post('/api/admin/appointments/' + id + '/check-in').expect(200);
        expect(checked.body.ticket.room_number).toBeNull();
        return { serviceId: f.service, ticketId: checked.body.ticket.ticket_id };
      }),
    );
    const call = (ticket, roomNumber) =>
      admin.post('/api/admin/queue/call-next').send({ ...ticket, roomNumber });
    await call(tickets[0]).expect(400);
    await call(tickets[0], 4).expect(400);
    const responses = await Promise.all(tickets.map((ticket) => call(ticket, 2)));
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = responses.findIndex((r) => r.status === 200);
    const loser = 1 - winner;
    expect(responses[winner].body.ticket.room_number).toBe(2);
    expect(responses[loser].body.error).toContain('room is occupied');
    const rooms = await admin.get('/api/admin/queue/rooms').expect(200);
    expect(rooms.body.rooms.map((r) => r.room_number)).toEqual([1, 2, 3]);
    expect(rooms.body.rooms[1].service_id).toBe(tickets[winner].serviceId);
    const waiting = await pool.query(
      'SELECT status,room_number FROM queue_tickets WHERE ticket_id=$1',
      [tickets[loser].ticketId],
    );
    expect(waiting.rows[0]).toEqual({ status: 'WAITING', room_number: null });
    await admin.post('/api/admin/queue/' + tickets[winner].ticketId + '/complete').expect(200);
    const retry = await call(tickets[loser], 2).expect(200);
    expect(retry.body.ticket).toMatchObject({ ticket_id: tickets[loser].ticketId, room_number: 2 });
  } finally {
    await removeFixture(other);
  }
});
test('suspended patients cannot check in and no missing ticket is allocated', async () => {
  const id = await legacy();
  await pool.query("UPDATE users SET status='SUSPENDED' WHERE user_id=$1", [fixture.users[0].id]);
  await admin.post('/api/admin/appointments/' + id + '/check-in').expect(409);
  expect(
    (await pool.query('SELECT 1 FROM queue_tickets WHERE appointment_id=$1', [id])).rowCount,
  ).toBe(0);
});
test('concurrent partial preferences preserve both changes', async () => {
  await Promise.all([
    patient.patch('/api/notifications/preferences').send({ appointmentAlerts: false }).expect(200),
    patient.patch('/api/notifications/preferences').send({ queueAlerts: false }).expect(200),
  ]);
  expect((await patient.get('/api/notifications/preferences')).body).toEqual({
    appointmentAlerts: false,
    queueAlerts: false,
  });
});
test('notification writes roll back with their transaction', async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await notifyEvent(
      {
        type: 'appointment.booked',
        userId: fixture.users[0].id,
        eventKey: 'rollback',
        message: 'Rolled back',
      },
      client,
    );
    await client.query('ROLLBACK');
    expect((await patient.get('/api/notifications')).body.notifications).toEqual([]);
  } finally {
    client.release();
  }
});
test('deletion racing with an event removes messages and preferences and prevents recreation', async () => {
  const id = fixture.users[0].id;
  await patient.patch('/api/notifications/preferences').send({ queueAlerts: true }).expect(200);
  await Promise.all([
    notifyEvent({
      type: 'queue.called',
      userId: id,
      eventKey: 'deletion-race',
      message: 'Personal message',
    }),
    patient
      .delete('/api/patients/me')
      .send({ password: PASSWORD, confirmation: 'DELETE' })
      .expect(200),
  ]);
  for (const table of ['notifications', 'notification_preferences'])
    expect((await pool.query('SELECT 1 FROM ' + table + ' WHERE user_id=$1', [id])).rowCount).toBe(
      0,
    );
  expect(
    await notifyEvent({
      type: 'queue.called',
      userId: id,
      eventKey: 'after-deletion',
      message: 'Must not persist',
    }),
  ).toEqual({ created: false, reason: 'inactive' });
});
test('deletion racing with reception leaves either an active visit or a deleted account, never both', async () => {
  const id = await legacy();
  const [deletion, checkin] = await Promise.all([
    patient.delete('/api/patients/me').send({ password: PASSWORD, confirmation: 'DELETE' }),
    admin.post('/api/admin/appointments/' + id + '/check-in'),
  ]);
  expect([deletion.status, checkin.status].sort()).toEqual([200, 409]);
  const row = (
    await pool.query(
      'SELECT u.deleted_at,a.status FROM users u JOIN appointments a ON a.user_id=u.user_id WHERE a.appointment_id=$1',
      [id],
    )
  ).rows[0];
  expect(!!row.deleted_at && row.status === 'CHECKED_IN').toBe(false);
});
