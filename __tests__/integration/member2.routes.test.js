
const request = require('supertest');
const app = require('../../src/app');
const pool = require('../../src/models/db');

describe('Member 2 API Integration Tests', () => {
  afterAll(async () => {
    await pool.end();
  });

  test('GET /api/users/test returns 200', async () => {
    const response = await request(app).get('/api/users/test');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      message: 'Patient Profile API is working',
    });
  });

  test('GET /api/appointments/test returns 200', async () => {
    const response = await request(app).get('/api/appointments/test');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      message: 'Appointment Booking API is working',
    });
  });
});
