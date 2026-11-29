const pool = require('../../src/models/db');
const { notifyEvent } = require('../../src/services/notification.service');
const { savePreferences } = require('../../src/models/Notification.model');

let userId;

beforeEach(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE '%@event.test'");
  const { rows } = await pool.query(
    `INSERT INTO users (full_name, email, phone, password_hash)
     VALUES ('Event Tester', 'tester@event.test', '91110009', 'x') RETURNING user_id`,
  );
  userId = rows[0].user_id;
});

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE '%@event.test'");
  await pool.end();
});

function booked(eventKey = 'appointment-1-booked') {
  return notifyEvent({
    type: 'appointment.booked',
    userId,
    eventKey,
    message: 'Your appointment is booked.',
  });
}

test('creates a notification for an enabled event', async () => {
  const result = await booked();
  expect(result.created).toBe(true);
  expect(result.notification.type).toBe('appointment.booked');
});

test('creates exactly one notification when the same event is retried', async () => {
  await booked();
  const retry = await booked();
  expect(retry).toEqual({ created: false, reason: 'duplicate' });
  const { rows } = await pool.query(
    'SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1',
    [userId],
  );
  expect(rows[0].n).toBe(1);
});

test('skips appointment events when appointment alerts are off', async () => {
  await savePreferences(userId, { appointmentAlerts: false, queueAlerts: true });
  expect(await booked()).toEqual({ created: false, reason: 'disabled' });
});

test('skips queue events when queue alerts are off but still sends appointment events', async () => {
  await savePreferences(userId, { appointmentAlerts: true, queueAlerts: false });
  const called = await notifyEvent({
    type: 'queue.called',
    userId,
    eventKey: 'ticket-1-called',
    message: 'Your number is being called.',
  });
  expect(called).toEqual({ created: false, reason: 'disabled' });
  expect((await booked()).created).toBe(true);
});

test('rejects unknown event types and missing fields', async () => {
  await expect(
    notifyEvent({ type: 'payment.made', userId, eventKey: 'x', message: 'x' }),
  ).rejects.toThrow('Unknown notification event type');
  await expect(
    notifyEvent({ type: 'queue.called', userId, eventKey: '', message: 'x' }),
  ).rejects.toThrow('notifyEvent needs');
});
