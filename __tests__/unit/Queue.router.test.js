const express = require('express');
const request = require('supertest');
const { getMyQueue } = require('../../src/models/Queue.model');
const queueRouter = require('../../src/routers/Queue.router');

jest.mock('../../src/models/Queue.model', () => ({
  getMyQueue: jest.fn(),
}));

function createApp(user) {
  const app = express();
  app.use((req, res, next) => {
    req.user = user;
    next();
  });
  app.use('/api/queue', queueRouter);
  return app;
}

describe('GET /api/queue/me', () => {
  afterEach(() => jest.clearAllMocks());

  test('requires an authenticated user', async () => {
    const response = await request(createApp(undefined)).get('/api/queue/me');

    expect(response.status).toBe(401);
    expect(response.body.error).toBe('Authentication required');
    expect(getMyQueue).not.toHaveBeenCalled();
  });

  test('allows only patient accounts', async () => {
    const response = await request(createApp({ user_id: 8, role: 'ADMIN' })).get('/api/queue/me');

    expect(response.status).toBe(403);
    expect(getMyQueue).not.toHaveBeenCalled();
  });

  test('loads queue data only for the authenticated patient', async () => {
    const ticket = { ticketId: 7, queueNumber: 15 };
    getMyQueue.mockResolvedValue(ticket);

    const response = await request(createApp({ user_id: 8, role: 'PATIENT' })).get('/api/queue/me');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ticket });
    expect(getMyQueue).toHaveBeenCalledWith(8);
  });

  test('accepts req.user.id from the shared JWT middleware', async () => {
    getMyQueue.mockResolvedValue({ ticketId: 7 });

    const response = await request(createApp({ id: 12, role: 'PATIENT' })).get('/api/queue/me');

    expect(response.status).toBe(200);
    expect(getMyQueue).toHaveBeenCalledWith(12);
  });
});
