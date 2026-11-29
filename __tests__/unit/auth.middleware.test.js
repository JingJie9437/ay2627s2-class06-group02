const jwt = require('jsonwebtoken');
const { requireAuth, requireRole } = require('../../src/middlewares/auth.middleware');
const { findUserById } = require('../../src/models/User.model');

jest.mock('../../src/models/User.model', () => ({
  findUserById: jest.fn(),
}));

const SECRET = 'unit-test-secret';

function mockRes() {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

beforeAll(() => {
  process.env.JWT_SECRET = SECRET;
});

describe('requireAuth', () => {
  test('accepts a valid Bearer token and sets req.user', async () => {
    const token = jwt.sign({ sub: '7', role: 'PATIENT' }, SECRET);
    const req = { headers: { authorization: `Bearer ${token}` } };
    const next = jest.fn();
    findUserById.mockResolvedValueOnce({ id: 7, role: 'PATIENT', status: 'ACTIVE' });
    await requireAuth(req, mockRes(), next);
    expect(next).toHaveBeenCalled();
    expect(req.user).toEqual({ id: 7, role: 'PATIENT' });
  });

  test('accepts a valid qnext_session cookie', async () => {
    const token = jwt.sign({ sub: '3', role: 'ADMIN' }, SECRET);
    const req = { headers: { cookie: `theme=dark; qnext_session=${token}` } };
    const next = jest.fn();
    findUserById.mockResolvedValueOnce({ id: 3, role: 'ADMIN', status: 'ACTIVE' });
    await requireAuth(req, mockRes(), next);
    expect(next).toHaveBeenCalled();
    expect(req.user).toEqual({ id: 3, role: 'ADMIN' });
  });

  test('returns 401 when no token is sent', () => {
    const res = mockRes();
    const next = jest.fn();
    requireAuth({ headers: {} }, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('returns 401 for a token signed with another secret', () => {
    const token = jwt.sign({ sub: '1', role: 'ADMIN' }, 'attacker-secret');
    const res = mockRes();
    requireAuth({ headers: { authorization: `Bearer ${token}` } }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Please log in to continue.' });
  });

  test('returns 401 with an expiry message for an expired token', () => {
    const token = jwt.sign(
      { sub: '1', role: 'PATIENT', exp: Math.floor(Date.now() / 1000) - 10 },
      SECRET,
    );
    const res = mockRes();
    requireAuth({ headers: { authorization: `Bearer ${token}` } }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Your session has expired. Please log in again.',
    });
  });
});

describe('requireRole', () => {
  test('calls next when the role is allowed', () => {
    const next = jest.fn();
    requireRole('ADMIN')({ user: { id: 1, role: 'ADMIN' } }, mockRes(), next);
    expect(next).toHaveBeenCalled();
  });

  test('returns 403 when the role is not allowed', () => {
    const res = mockRes();
    const next = jest.fn();
    requireRole('ADMIN')({ user: { id: 2, role: 'PATIENT' } }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  test('returns 401 when there is no logged-in user', () => {
    const res = mockRes();
    requireRole('ADMIN')({}, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
  });
});
