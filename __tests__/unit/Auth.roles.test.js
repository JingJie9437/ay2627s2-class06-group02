const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

jest.mock('../../src/models/db', () => ({
  query: jest.fn(() => {
    throw new Error('Role tests must not access a database.');
  }),
}));
jest.mock('../../src/models/User.model', () => ({
  findUserForLogin: jest.fn(),
  findUserById: jest.fn(),
  resetFailedLogins: jest.fn(),
}));

const app = require('../../src/app');
const {
  findUserForLogin,
  findUserById,
  resetFailedLogins,
} = require('../../src/models/User.model');

const secret = 'unit-test-jwt-secret';
const password = 'ValidPassword123';
const account = {
  id: 42,
  email: 'person@example.test',
  status: 'ACTIVE',
  passwordHash: bcrypt.hashSync(password, 4),
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(process, 'env', { ...process.env, JWT_SECRET: secret });
});

afterEach(() => jest.restoreAllMocks());

test.each(['PATIENT', 'ADMIN'])('%s can log in and use the resulting session', async (role) => {
  const user = { ...account, role };
  findUserForLogin.mockResolvedValue(user);
  findUserById.mockResolvedValue({ id: user.id, role, status: user.status });
  const agent = request.agent(app);

  const login = await agent.post('/api/auth/login').send({ identifier: user.email, password });
  expect(login.status).toBe(200);
  expect(login.body.user.role).toBe(role);
  expect((await agent.get('/api/auth/me')).status).toBe(200);

  for (const route of [
    '/admin-services.html',
    '/admin-dashboard.html?view=check-in',
    '/admin-queue.html',
  ]) {
    const page = await agent.get(route);
    if (role === 'ADMIN') {
      expect(page.status).toBe(200);
      expect(page.headers['cache-control']).toBe('no-store');
    } else {
      expect(page.status).toBe(302);
      expect(page.headers.location).toBe('/patient-dashboard.html');
    }
  }
});

test.each(['STAFF', 'UNKNOWN'])('rejects login for an active %s account', async (role) => {
  findUserForLogin.mockResolvedValue({ ...account, role });

  const response = await request(app)
    .post('/api/auth/login')
    .send({ identifier: account.email, password });

  expect(response.status).toBe(401);
  expect(response.body.token).toBeUndefined();
  expect(response.headers['set-cookie']).toBeUndefined();
  expect(resetFailedLogins).not.toHaveBeenCalled();
});

test('an existing signed STAFF session cannot access authenticated or admin routes', async () => {
  findUserById.mockResolvedValue({ id: account.id, role: 'STAFF', status: 'ACTIVE' });
  const token = jwt.sign({ sub: String(account.id), role: 'STAFF' }, secret);

  for (const path of ['/api/auth/me', '/api/admin/services']) {
    const response = await request(app).get(path).set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(401);
  }

  const page = await request(app)
    .get('/admin-services.html')
    .set('Cookie', `qnext_session=${token}`);
  expect(page.status).toBe(302);
  expect(page.headers.location).toBe('/login.html?expired=1');
});
