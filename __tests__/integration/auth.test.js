const request = require('supertest');
const bcrypt = require('bcryptjs');
const { randomInt } = require('node:crypto');
const app = require('../../src/app');
const pool = require('../../src/models/db');

const patient = {
  fullName: 'Tan Ah Kow',
  email: 'tan@qnext-auth-fixture.test',
  phone: '9123 4567',
  password: 'abc12345',
  confirmPassword: 'abc12345',
  agreeTerms: true,
};

function register(body = patient) {
  return request(app).post('/api/auth/register').send(body);
}

function login(identifier, password) {
  return request(app).post('/api/auth/login').send({ identifier, password });
}

beforeEach(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE '%@qnext-auth-fixture.test'");
});

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE '%@qnext-auth-fixture.test'");
  await pool.end();
});

describe('POST /api/auth/register', () => {
  test('creates a patient without signing them in', async () => {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/register').send(patient);
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      email: 'tan@qnext-auth-fixture.test',
      phone: '91234567',
      role: 'PATIENT',
    });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.token).toBeUndefined();
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  test('stores the password as a bcrypt hash', async () => {
    await register();
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE email = $1', [
      'tan@qnext-auth-fixture.test',
    ]);
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$10\$/);
  });

  test('always creates PATIENT even if a role is sent', async () => {
    const res = await register({ ...patient, role: 'ADMIN' });
    expect(res.body.user.role).toBe('PATIENT');
  });

  test('returns 400 with field errors for invalid input', async () => {
    const res = await register({ ...patient, phone: '1234', email: 'bad' });
    expect(res.status).toBe(400);
    expect(res.body.errors).toHaveProperty('phone');
    expect(res.body.errors).toHaveProperty('email');
  });

  test('returns 400 for a multibyte password over the 72-byte bcrypt limit', async () => {
    const password = 'é'.repeat(36) + 'A1';
    const res = await register({ ...patient, password, confirmPassword: password });
    expect(res.status).toBe(400);
    expect(res.body.errors).toHaveProperty('password');
  });

  test('returns 409 for a duplicate email', async () => {
    await register();
    const res = await register({ ...patient, phone: '81234567' });
    expect(res.status).toBe(409);
    expect(res.body.errors).toHaveProperty('email');
  });

  test('returns 409 for a duplicate phone', async () => {
    await register();
    const res = await register({ ...patient, email: 'other@qnext-auth-fixture.test' });
    expect(res.status).toBe(409);
    expect(res.body.errors).toHaveProperty('phone');
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await register();
  });

  test('logs in with email and sets the session cookie', async () => {
    const res = await login('TAN@qnext-auth-fixture.test', 'abc12345');
    expect(res.status).toBe(200);
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.headers['set-cookie'][0]).toMatch(/^qnext_session=/);
  });

  test('logs in with phone in any format', async () => {
    const res = await login('+65 9123 4567', 'abc12345');
    expect(res.status).toBe(200);
  });

  test('gives the same 401 message for a wrong password and an unknown account', async () => {
    const wrongPassword = await login('tan@qnext-auth-fixture.test', 'wrong1234');
    const unknown = await login('nobody@qnext-auth-fixture.test', 'abc12345');
    expect(wrongPassword.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknown.body);
  });

  test('rejects a login password longer than 72 bytes even if its first 72 bytes match', async () => {
    const stored = 'é'.repeat(35) + 'A1';
    await register({
      ...patient,
      email: 'bytes@qnext-auth-fixture.test',
      phone: '81239876',
      password: stored,
      confirmPassword: stored,
    });
    expect((await login('bytes@qnext-auth-fixture.test', stored)).status).toBe(200);
    expect((await login('bytes@qnext-auth-fixture.test', `${stored}XYZ`)).status).toBe(401);
  });

  test('returns 400 when fields are missing', async () => {
    const res = await request(app).post('/api/auth/login').send({});
    expect(res.status).toBe(400);
  });

  test('locks the account after 5 failed attempts and refuses the correct password', async () => {
    for (let i = 0; i < 4; i += 1) {
      expect((await login('tan@qnext-auth-fixture.test', 'wrong1234')).status).toBe(401);
    }
    expect((await login('tan@qnext-auth-fixture.test', 'wrong1234')).status).toBe(423);
    const correct = await login('tan@qnext-auth-fixture.test', 'abc12345');
    expect(correct.status).toBe(423);
    expect(correct.body.error).toMatch(/Too many failed attempts/);
  });

  test('resets the failure count after a successful login', async () => {
    await login('tan@qnext-auth-fixture.test', 'wrong1234');
    await login('tan@qnext-auth-fixture.test', 'abc12345');
    const { rows } = await pool.query('SELECT failed_login_count FROM users WHERE email = $1', [
      'tan@qnext-auth-fixture.test',
    ]);
    expect(rows[0].failed_login_count).toBe(0);
  });
});

describe('session routes', () => {
  test('GET /me works with the session cookie and fails after logout', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send(patient);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    await agent.post('/api/auth/login').send({
      identifier: patient.email,
      password: patient.password,
    });
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.email).toBe('tan@qnext-auth-fixture.test');

    const out = await agent.post('/api/auth/logout');
    expect(out.status).toBe(200);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  test('GET /me returns 401 without a session', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });

  test('GET /users returns 403 for a patient and 200 for an admin', async () => {
    await register();
    const patientToken = (await login(patient.email, patient.password)).body.token;
    const adminEmail = 'admin@qnext-auth-fixture.test';
    await pool.query(
      "INSERT INTO users (full_name,email,phone,password_hash,role) VALUES ('Fixture Admin',$1,$2,$3,'ADMIN')",
      [adminEmail, String(randomInt(90000000, 100000000)), await bcrypt.hash(patient.password, 4)],
    );
    const adminToken = (await login(adminEmail, patient.password)).body.token;

    const asPatient = await request(app)
      .get('/api/auth/users')
      .set('Authorization', `Bearer ${patientToken}`);
    expect(asPatient.status).toBe(403);

    const asAdmin = await request(app)
      .get('/api/auth/users')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(asAdmin.status).toBe(200);
    expect(asAdmin.body.some((u) => u.role === 'ADMIN')).toBe(true);
  });
});
