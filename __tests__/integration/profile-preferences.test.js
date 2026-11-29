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

const { getBookingWindow } = require('../../src/validators/appointmentWindow');
test.each(['2002-06-15', '2000-02-29', '1900-01-01', null])(
  'birth date %p persists through profile and authentication',
  async (dateOfBirth) => {
    const response = await patient.patch('/api/patients/me').send({ dateOfBirth });
    expect(response.status).toBe(200);
    expect(response.body.dateOfBirth).toBe(dateOfBirth);
    expect((await patient.get('/api/patients/me')).body.dateOfBirth).toBe(dateOfBirth);
    expect((await patient.get('/api/auth/me')).body.dateOfBirth).toBe(dateOfBirth);
  },
);
test.each(['1899-12-31', '2026-02-30', 'not-a-date', '', false])(
  'invalid birth date %p does not alter the patient',
  async (dateOfBirth) => {
    const before = (await patient.get('/api/patients/me')).body;
    expect((await patient.patch('/api/patients/me').send({ dateOfBirth })).status).toBe(400);
    expect((await patient.get('/api/patients/me')).body).toEqual(before);
  },
);
test('future birth dates are rejected', async () => {
  const response = await patient
    .patch('/api/patients/me')
    .send({ dateOfBirth: getBookingWindow().maxDate });
  expect(response.status).toBe(400);
  expect(response.body.details.dateOfBirth).toContain('today');
});
