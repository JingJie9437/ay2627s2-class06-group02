const request = require('supertest');
const app = require('../../src/app');
const { pool, PASSWORD, createFixture, removeFixture } = require('../helpers/qnext.fixtures');
let fixture;
let patient;
beforeAll(async () => {
  fixture = await createFixture();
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

test.each(['en', 'zh', 'ms', 'ta'])(
  'language %s persists only for the authenticated patient',
  async (preferredLanguage) => {
    const other = (
      await pool.query('SELECT preferred_language FROM users WHERE user_id=$1', [
        fixture.users[1].id,
      ])
    ).rows[0];
    const response = await patient.patch('/api/patients/me').send({ preferredLanguage });
    expect(response.status).toBe(200);
    expect(response.body.preferredLanguage).toBe(preferredLanguage);
    expect((await patient.get('/api/patients/me')).body.preferredLanguage).toBe(preferredLanguage);
    expect((await patient.get('/api/auth/me')).body.preferredLanguage).toBe(preferredLanguage);
    expect(
      (
        await pool.query('SELECT preferred_language FROM users WHERE user_id=$1', [
          fixture.users[1].id,
        ])
      ).rows[0],
    ).toEqual(other);
  },
);
test.each(['fr', '', null, 1, ['en'], { code: 'en' }])(
  'unsupported language %p is rejected without writing',
  async (preferredLanguage) => {
    const before = (await patient.get('/api/patients/me')).body;
    expect((await patient.patch('/api/patients/me').send({ preferredLanguage })).status).toBe(400);
    expect((await patient.get('/api/patients/me')).body).toEqual(before);
  },
);
