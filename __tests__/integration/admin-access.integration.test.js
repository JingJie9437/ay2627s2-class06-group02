const request = require('supertest');
const app = require('../../src/app');
const { pool, PASSWORD, createFixture, removeFixture } = require('../helpers/qnext.fixtures');

let fixture;
let patient;
let admin;
const pages = ['admin-services.html', 'admin-doctors.html', 'admin-schedules.html'];
const receptionPages = ['admin-dashboard.html', 'admin-queue.html'];

beforeAll(async () => {
  fixture = await createFixture();
  patient = request.agent(app);
  admin = request.agent(app);
  for (const [agent, user] of [
    [patient, fixture.users[0]],
    [admin, fixture.users[2]],
  ]) {
    expect(
      (await agent.post('/api/auth/login').send({ identifier: user.email, password: PASSWORD }))
        .status,
    ).toBe(200);
  }
});

afterAll(async () => {
  await removeFixture(fixture);
  await pool.end();
});

test.each(pages)('anonymous visitors cannot receive %s', async (page) => {
  const response = await request(app).get(`/${page}`);
  expect(response.status).toBe(302);
  expect(response.headers.location).toBe('/login.html?expired=1');
  expect(response.text).not.toMatch(/admin portal/i);
});

test.each(pages)('patients cannot receive %s even with a direct link', async (page) => {
  const response = await patient.get(`/${page}`);
  expect(response.status).toBe(302);
  expect(response.headers.location).toBe('/patient-dashboard.html');
  expect(response.text).not.toMatch(/admin portal/i);
});

test.each(pages)('admins can receive %s and it cannot be cached', async (page) => {
  const response = await admin.get(`/${page}`);
  expect(response.status).toBe(200);
  expect(response.text).toMatch(/admin portal/i);
  expect(response.headers['cache-control']).toBe('no-store');
});

test.each(receptionPages)(
  'reception document %s requires a current admin session',
  async (page) => {
    expect((await request(app).get(`/${page}`)).headers.location).toBe('/login.html?expired=1');
    expect((await patient.get(`/${page}`)).headers.location).toBe('/patient-dashboard.html');
    const response = await admin.get(`/${page}`);
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).toContain('Reception sidebar');
  },
);

test.each(['services', 'doctors', 'doctor-schedules'])(
  'admin %s API rejects patients and allows admins',
  async (resource) => {
    expect((await patient.get(`/api/admin/${resource}`)).status).toBe(403);
    expect((await admin.get(`/api/admin/${resource}`)).status).toBe(200);
  },
);

test.each(['/ADMIN-SERVICES.HTML', '/admin-services.html/', '/%61dmin-services.html'])(
  'alternate URL %s does not expose an admin document to patients',
  async (url) => {
    const response = await patient.get(url);
    expect([302, 404]).toContain(response.status);
    expect(response.text).not.toMatch(/admin portal/i);
  },
);

test('a suspended admin loses access despite an existing session', async () => {
  await pool.query("UPDATE users SET status = 'SUSPENDED' WHERE user_id = $1", [
    fixture.users[2].id,
  ]);
  expect((await admin.get('/admin-services.html')).headers.location).toBe('/login.html?expired=1');
  expect((await admin.get('/admin-queue.html')).headers.location).toBe('/login.html?expired=1');
  expect((await admin.get('/api/admin/services')).status).toBe(401);
});
