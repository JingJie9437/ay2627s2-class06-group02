const request = require('supertest');
const app = require('../../src/app');
const pool = require('../../src/models/db');
const { createNotification } = require('../../src/models/Notification.model');

const password = 'abc12345';
let alice;
let bob;

async function makePatient(name, email, phone) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send({
    fullName: name,
    email,
    phone,
    password,
    confirmPassword: password,
    agreeTerms: true,
  });
  await agent.post('/api/auth/login').send({ identifier: email, password });
  return { agent, id: res.body.user.id };
}

beforeEach(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE '%@notify.test'");
  alice = await makePatient('Alice Tan', 'alice@notify.test', '91110001');
  bob = await makePatient('Bob Lim', 'bob@notify.test', '91110002');
});

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE '%@notify.test'");
  await pool.end();
});

function notify(userId, eventKey, type = 'appointment.booked') {
  return createNotification({ userId, type, message: `Test ${eventKey}`, eventKey });
}

describe('createNotification', () => {
  test('creates a notification once per user and event key', async () => {
    const first = await notify(alice.id, 'appt-1-booked');
    const retry = await notify(alice.id, 'appt-1-booked');
    expect(first).toMatchObject({ type: 'appointment.booked', isRead: false });
    expect(retry).toBeNull();
    const { rows } = await pool.query(
      'SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1',
      [alice.id],
    );
    expect(rows[0].n).toBe(1);
  });

  test('rejects an unknown notification type', async () => {
    await expect(notify(alice.id, 'x', 'payment.made')).rejects.toThrow();
  });
});

describe('GET /api/notifications', () => {
  test('returns 401 without a session', async () => {
    expect((await request(app).get('/api/notifications')).status).toBe(401);
  });

  test('lists only the logged-in user’s notifications, newest first, with unread count', async () => {
    await notify(alice.id, 'a1');
    await notify(alice.id, 'a2', 'queue.called');
    await notify(bob.id, 'b1');

    const res = await alice.agent.get('/api/notifications');
    expect(res.status).toBe(200);
    expect(res.body.unreadCount).toBe(2);
    expect(res.body.notifications).toHaveLength(2);
    expect(res.body.notifications[0].type).toBe('queue.called');
    expect(res.body.notifications.every((n) => n.message.startsWith('Test a'))).toBe(true);
  });
});

describe('PATCH /api/notifications/:id/read', () => {
  test('marks the user’s own notification as read', async () => {
    const n = await notify(alice.id, 'a1');
    const res = await alice.agent.patch(`/api/notifications/${n.id}/read`);
    expect(res.status).toBe(200);
    expect(res.body.isRead).toBe(true);
    expect((await alice.agent.get('/api/notifications')).body.unreadCount).toBe(0);
  });

  test('returns 404 for another user’s notification and leaves it unchanged', async () => {
    const n = await notify(bob.id, 'b1');
    const res = await alice.agent.patch(`/api/notifications/${n.id}/read`);
    expect(res.status).toBe(404);
    const { rows } = await pool.query(
      'SELECT is_read FROM notifications WHERE notification_id = $1',
      [n.id],
    );
    expect(rows[0].is_read).toBe(false);
  });

  test('returns 400 for an invalid ID', async () => {
    expect((await alice.agent.patch('/api/notifications/abc/read')).status).toBe(400);
  });
});

describe('PATCH /api/notifications/:id/archive', () => {
  test('moves the notification from the inbox to the archived view', async () => {
    const n = await notify(alice.id, 'a1');
    expect((await alice.agent.patch(`/api/notifications/${n.id}/archive`)).status).toBe(200);

    const inbox = await alice.agent.get('/api/notifications');
    const archived = await alice.agent.get('/api/notifications?view=archived');
    expect(inbox.body.notifications).toHaveLength(0);
    expect(archived.body.notifications).toHaveLength(1);
    expect(archived.body.notifications[0].isArchived).toBe(true);
  });

  test('returns 404 when archiving another user’s notification', async () => {
    const n = await notify(bob.id, 'b1');
    expect((await alice.agent.patch(`/api/notifications/${n.id}/archive`)).status).toBe(404);
  });
});
