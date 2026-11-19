'use strict';

const request = require('supertest');
const express = require('express');

jest.mock('../../src/middlewares/auth.middleware', () => ({
  requireAuth: (req, res, next) => {
    req.user = { id: 7, role: 'PATIENT' };
    next();
  },
  requireRole: () => (req, res, next) => next(),
}));

const appointmentBookingRouter = require('../../src/routers/AppointmentBooking.router');

const app = express();

app.use(express.json());
app.use('/api/appointments', appointmentBookingRouter);

describe('Appointment Booking API', () => {
  test('rejects invalid booking fields with HTTP 400', async () => {
    const response = await request(app).post('/api/appointments').send({
      serviceId: -1,
      doctorId: 'invalid',
      appointmentDate: '2099-12-15',
      appointmentTime: '25:90',
    });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Invalid appointment information.');
    expect(response.body.details.serviceId).toBeDefined();
    expect(response.body.details.doctorId).toBeDefined();
    expect(response.body.details.appointmentTime).toBeDefined();
  });

  test('rejects past appointments with HTTP 400', async () => {
    const response = await request(app).post('/api/appointments').send({
      serviceId: 1,
      doctorId: 1,
      appointmentDate: '2020-01-01',
      appointmentTime: '10:30',
    });

    expect(response.status).toBe(400);
    expect(response.body.details.appointmentDate).toBeDefined();
  });

  test('returns HTTP 503 while scheduling integration is unavailable', async () => {
    const response = await request(app).post('/api/appointments').send({
      serviceId: 1,
      doctorId: 1,
      appointmentDate: '2099-12-15',
      appointmentTime: '10:30',
    });

    expect(response.status).toBe(503);
    expect(response.body.error).toBe('Appointment booking is not available yet.');
  });
});
