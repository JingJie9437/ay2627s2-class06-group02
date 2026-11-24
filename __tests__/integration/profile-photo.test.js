const request = require('supertest');
const app = require('../../src/app');
const { pool, PASSWORD, createFixture, removeFixture } = require('../helpers/qnext.fixtures');
const { createPhotoPng } = require('../helpers/profilePhoto.fixture');

let fixture;
let patient;
let other;
let admin;
const photo = createPhotoPng();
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
beforeEach(async () => {
  await pool.query('DELETE FROM patient_profile_photos WHERE user_id=ANY($1::int[])', [
    fixture.users.map((user) => user.id),
  ]);
  await pool.query("UPDATE users SET status='ACTIVE' WHERE user_id=ANY($1::int[])", [
    fixture.users.map((user) => user.id),
  ]);
});
afterAll(async () => {
  await removeFixture(fixture);
  await pool.end();
});
const upload = (agent, bytes = photo, mime = 'image/png') =>
  agent.put('/api/patients/me/photo').set('Content-Type', mime).send(bytes);

test('only an authenticated patient can read, upload or remove their photo', async () => {
  for (const method of ['get', 'put', 'delete']) {
    expect((await request(app)[method]('/api/patients/me/photo')).status).toBe(401);
    expect((await admin[method]('/api/patients/me/photo')).status).toBe(403);
  }
});
test('saves the actual image to the account and returns only its URL with profile information', async () => {
  const before = (await patient.get('/api/patients/me')).body;
  expect(before.photoUrl).toBeNull();
  expect((await upload(patient)).status).toBe(200);
  const stored = (
    await pool.query(
      'SELECT image_data,content_type FROM patient_profile_photos WHERE user_id=$1',
      [fixture.users[0].id],
    )
  ).rows[0];
  expect(stored.image_data.equals(photo)).toBe(true);
  expect(stored.content_type).toBe('image/png');
  const profile = (await patient.get('/api/patients/me')).body;
  expect(profile).toEqual({ ...before, photoUrl: '/api/patients/me/photo' });
  expect(profile.image_data).toBeUndefined();
  const response = await patient.get('/api/patients/me/photo');
  expect(response.status).toBe(200);
  expect(response.headers['content-type']).toBe('image/png');
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.headers['x-content-type-options']).toBe('nosniff');
  expect(response.body.equals(photo)).toBe(true);
});
test('photo data is private to its owner even if another user supplies their ID', async () => {
  await upload(patient);
  expect((await other.get('/api/patients/me/photo?userId=' + fixture.users[0].id)).status).toBe(
    404,
  );
  expect((await other.get('/api/patients/' + fixture.users[0].id + '/photo')).status).toBe(404);
  const otherPhoto = createPhotoPng([150, 60, 90, 255]);
  expect(
    (
      await other
        .put('/api/patients/me/photo?userId=' + fixture.users[0].id)
        .set('Content-Type', 'image/png')
        .send(otherPhoto)
    ).status,
  ).toBe(200);
  expect((await patient.get('/api/patients/me/photo')).body.equals(photo)).toBe(true);
});
test('replacement updates a single photo record and removal preserves the account', async () => {
  await upload(patient);
  const next = createPhotoPng([160, 120, 60, 255]);
  expect((await upload(patient, next)).status).toBe(200);
  expect((await patient.get('/api/patients/me/photo')).body.equals(next)).toBe(true);
  expect(
    (
      await pool.query('SELECT user_id FROM patient_profile_photos WHERE user_id=$1', [
        fixture.users[0].id,
      ])
    ).rows,
  ).toHaveLength(1);
  expect((await patient.delete('/api/patients/me/photo')).status).toBe(200);
  expect((await patient.get('/api/patients/me/photo')).status).toBe(404);
  expect((await patient.get('/api/patients/me')).body.photoUrl).toBeNull();
});
test('unsupported, fake, oversized and malformed uploads preserve the saved image', async () => {
  await upload(patient);
  for (const [bytes, mime] of [
    [Buffer.from('<svg></svg>'), 'image/svg+xml'],
    [Buffer.from('not an image'), 'image/png'],
    [photo, 'image/jpeg'],
  ]) {
    expect((await upload(patient, bytes, mime)).status).toBe(400);
  }
  expect((await upload(patient, Buffer.alloc(524289))).status).toBe(413);
  expect((await patient.get('/api/patients/me/photo')).body.equals(photo)).toBe(true);
});
test('general profile edits cannot assign an external image URL', async () => {
  expect(
    (await patient.patch('/api/patients/me').send({ photoUrl: 'https://example.test/photo.png' }))
      .status,
  ).toBe(400);
});
test('a suspended patient cannot retrieve their stored photo', async () => {
  await upload(patient);
  await pool.query("UPDATE users SET status='SUSPENDED' WHERE user_id=$1", [fixture.users[0].id]);
  expect((await patient.get('/api/patients/me/photo')).status).toBe(401);
});
