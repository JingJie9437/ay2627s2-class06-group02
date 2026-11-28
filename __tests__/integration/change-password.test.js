const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../../src/app');
const { pool, PASSWORD, createFixture, removeFixture } = require('../helpers/qnext.fixtures');

let fixture;
let patient;
let originalHash;
const NEW_PASSWORD = 'Replacement456!';
const payload = () => ({
  currentPassword: PASSWORD,
  newPassword: NEW_PASSWORD,
  confirmPassword: NEW_PASSWORD,
});
const stored = async (id = fixture.users[0].id) =>
  (await pool.query('SELECT password_hash, failed_login_count FROM users WHERE user_id=$1', [id]))
    .rows[0];

beforeAll(async () => {
  fixture = await createFixture();
  originalHash = await bcrypt.hash(PASSWORD, 4);
});
beforeEach(async () => {
  await pool.query(
    "UPDATE users SET password_hash=$1,failed_login_count=0,locked_until=NULL,status='ACTIVE' WHERE user_id=ANY($2::int[])",
    [originalHash, fixture.users.map((user) => user.id)],
  );
  patient = request.agent(app);
  expect(
    (
      await patient
        .post('/api/auth/login')
        .send({ identifier: fixture.users[0].email, password: PASSWORD })
    ).status,
  ).toBe(200);
});
afterAll(async () => {
  await removeFixture(fixture);
  await pool.end();
});

test('requires authentication before any password change', async () => {
  expect((await request(app).post('/api/auth/change-password').send(payload())).status).toBe(401);
  expect((await stored()).password_hash).toBe(originalHash);
});

test('stores only a new salted hash, preserves profile data, and accepts only the new login password', async () => {
  const profileBefore = (await patient.get('/api/patients/me')).body;
  const response = await patient.post('/api/auth/change-password').send(payload());
  expect(response.status).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.body).toEqual({ message: 'Password changed successfully.' });
  const user = await stored();
  expect(user.password_hash).not.toBe(NEW_PASSWORD);
  expect(user.password_hash).not.toBe(originalHash);
  expect(bcrypt.getRounds(user.password_hash)).toBe(10);
  expect(await bcrypt.compare(NEW_PASSWORD, user.password_hash)).toBe(true);
  expect(await bcrypt.compare(PASSWORD, user.password_hash)).toBe(false);
  expect((await stored(fixture.users[1].id)).password_hash).toBe(originalHash);
  expect((await patient.get('/api/patients/me')).body).toEqual(profileBefore);
  expect(JSON.stringify(profileBefore)).not.toMatch(/password|hash/i);
  expect(
    (
      await request(app)
        .post('/api/auth/login')
        .send({ identifier: fixture.users[0].email, password: PASSWORD })
    ).status,
  ).toBe(401);
  expect(
    (
      await request(app)
        .post('/api/auth/login')
        .send({ identifier: fixture.users[0].email, password: NEW_PASSWORD })
    ).status,
  ).toBe(200);
});

test('rejects an incorrect current password without replacing its hash', async () => {
  const response = await patient
    .post('/api/auth/change-password')
    .send({ ...payload(), currentPassword: 'Incorrect123!' });
  expect(response.status).toBe(400);
  expect(response.body.errors.currentPassword).toBeDefined();
  expect((await stored()).password_hash).toBe(originalHash);
  expect((await stored()).failed_login_count).toBe(1);
});

test.each([
  { newPassword: 'weak', confirmPassword: 'weak' },
  { newPassword: NEW_PASSWORD, confirmPassword: 'Mismatch123!' },
  { newPassword: PASSWORD, confirmPassword: PASSWORD },
  { newPassword: `A1${'é'.repeat(36)}`, confirmPassword: `A1${'é'.repeat(36)}` },
])('invalid new passwords never change the database', async (invalid) => {
  expect(
    (await patient.post('/api/auth/change-password').send({ ...payload(), ...invalid })).status,
  ).toBe(400);
  expect(await stored()).toEqual({ password_hash: originalHash, failed_login_count: 0 });
});

test('cannot change another account by supplying its user ID', async () => {
  expect(
    (
      await patient
        .post('/api/auth/change-password')
        .send({ ...payload(), userId: fixture.users[1].id })
    ).status,
  ).toBe(400);
  expect((await stored(fixture.users[1].id)).password_hash).toBe(originalHash);
});

test('limits attempts to guess the current password using the existing account lockout', async () => {
  for (let index = 0; index < 5; index++) {
    const response = await patient
      .post('/api/auth/change-password')
      .send({ ...payload(), currentPassword: 'Incorrect123!' });
    expect(response.status).toBe(index === 4 ? 423 : 400);
  }
  expect((await patient.post('/api/auth/change-password').send(payload())).status).toBe(423);
  expect((await stored()).password_hash).toBe(originalHash);
});

test('concurrent changes using the same old password cannot both succeed', async () => {
  const alternative = 'Alternative789!';
  const responses = await Promise.all([
    patient.post('/api/auth/change-password').send(payload()),
    patient
      .post('/api/auth/change-password')
      .send({ ...payload(), newPassword: alternative, confirmPassword: alternative }),
  ]);
  expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
  expect(responses.filter((response) => [400, 409].includes(response.status))).toHaveLength(1);
  // Verify the winning password against the stored hash rather than request order.
  const hash = (await stored()).password_hash;
  const accepted = await Promise.all(
    [NEW_PASSWORD, alternative].map((password) => bcrypt.compare(password, hash)),
  );
  expect(accepted.filter(Boolean)).toHaveLength(1);
});

test('a suspended account cannot change its password through an existing session', async () => {
  await pool.query("UPDATE users SET status='SUSPENDED' WHERE user_id=$1", [fixture.users[0].id]);
  expect((await patient.post('/api/auth/change-password').send(payload())).status).toBe(401);
  expect((await stored()).password_hash).toBe(originalHash);
});
