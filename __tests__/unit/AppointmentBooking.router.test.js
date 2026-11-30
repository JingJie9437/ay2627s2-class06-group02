'use strict';

beforeAll(() => jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2099-12-14T04:00:00Z')));
afterAll(() => jest.restoreAllMocks());

const request = require('supertest');
const express = require('express');

jest.mock('../../src/middlewares/auth.middleware', () => ({
  requireAuth: (req, res, next) => {
    req.user = { id: 7, role: 'PATIENT' };
    next();
  },
  requireRole: () => (req, res, next) => next(),
}));

jest.mock('../../src/models/AppointmentBooking.model', () => ({
  createAppointment: jest.fn(),
}));

jest.mock('../../src/models/AppointmentManagement.model', () => ({
  getPatientAppointments: jest.fn(),
  cancelPatientAppointment: jest.fn(),
  reschedulePatientAppointment: jest.fn(),
}));

const { createAppointment } = require('../../src/models/AppointmentBooking.model');

const {
  getPatientAppointments,
  cancelPatientAppointment,
  reschedulePatientAppointment,
} = require('../../src/models/AppointmentManagement.model');

const appointmentBookingRouter = require('../../src/routers/AppointmentBooking.router');

const app = express();

app.use(express.json());
app.use('/api/appointments', appointmentBookingRouter);

describe('Appointment Booking API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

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
    expect(createAppointment).not.toHaveBeenCalled();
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
    expect(createAppointment).not.toHaveBeenCalled();
  });

  test('books a valid appointment with HTTP 201', async () => {
    const booking = {
      serviceId: 1,
      doctorId: 1,
      appointmentDate: '2099-12-15',
      appointmentTime: '10:30',
    };

    const appointment = {
      appointmentId: 12,
      userId: 7,
      ...booking,
      status: 'BOOKED',
    };

    createAppointment.mockResolvedValue(appointment);

    const response = await request(app).post('/api/appointments').send(booking);

    expect(response.status).toBe(201);
    expect(response.body.message).toBe('Appointment booked successfully.');
    expect(response.body.appointment).toEqual(appointment);
    expect(createAppointment).toHaveBeenCalledWith(7, booking);
    expect(createAppointment).toHaveBeenCalledTimes(1);
  });

  test('forwards booking model errors to Express error handling', async () => {
    const booking = {
      serviceId: 1,
      doctorId: 1,
      appointmentDate: '2099-12-15',
      appointmentTime: '10:30',
    };

    createAppointment.mockRejectedValue(new Error('Database unavailable'));

    const response = await request(app).post('/api/appointments').send(booking);

    expect(response.status).toBe(500);
    expect(createAppointment).toHaveBeenCalledWith(7, booking);
  });
});

describe('Patient Appointment Retrieval API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('returns the authenticated patient appointments with HTTP 200', async () => {
    const appointments = [
      {
        appointmentId: 12,
        userId: 7,
        serviceId: 1,
        doctorId: 2,
        appointmentDate: '2099-12-15',
        appointmentTime: '10:30:00',
        status: 'BOOKED',
      },
    ];

    getPatientAppointments.mockResolvedValue(appointments);

    const response = await request(app).get('/api/appointments/me');

    expect(response.status).toBe(200);
    expect(response.body).toEqual(appointments);
    expect(getPatientAppointments).toHaveBeenCalledWith(7);
    expect(getPatientAppointments).toHaveBeenCalledTimes(1);
  });

  test('returns an empty array when the patient has no appointments', async () => {
    getPatientAppointments.mockResolvedValue([]);

    const response = await request(app).get('/api/appointments/me');

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
    expect(getPatientAppointments).toHaveBeenCalledWith(7);
  });

  test('forwards database errors to Express error handling', async () => {
    getPatientAppointments.mockRejectedValue(new Error('Database unavailable'));

    const response = await request(app).get('/api/appointments/me');

    expect(response.status).toBe(500);
    expect(getPatientAppointments).toHaveBeenCalledWith(7);
  });
});

describe('Patient Appointment Cancellation API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('cancels an eligible appointment with HTTP 200', async () => {
    const cancelledAppointment = {
      appointmentId: 12,
      userId: 7,
      serviceId: 1,
      doctorId: 2,
      appointmentDate: '2099-12-15',
      appointmentTime: '10:30:00',
      status: 'CANCELLED',
    };

    cancelPatientAppointment.mockResolvedValue(cancelledAppointment);

    const response = await request(app).post('/api/appointments/12/cancel');

    expect(response.status).toBe(200);
    expect(response.body.message).toBe('Appointment cancelled successfully.');
    expect(response.body.appointment).toEqual(cancelledAppointment);
    expect(cancelPatientAppointment).toHaveBeenCalledWith(7, 12);
    expect(cancelPatientAppointment).toHaveBeenCalledTimes(1);
  });

  test('rejects an invalid appointment ID with HTTP 400', async () => {
    const response = await request(app).post('/api/appointments/invalid/cancel');

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Invalid appointment ID.');
    expect(cancelPatientAppointment).not.toHaveBeenCalled();
  });

  test('rejects a non-positive appointment ID with HTTP 400', async () => {
    const response = await request(app).post('/api/appointments/0/cancel');

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Invalid appointment ID.');
    expect(cancelPatientAppointment).not.toHaveBeenCalled();
  });

  test('returns HTTP 404 when an appointment cannot be cancelled', async () => {
    cancelPatientAppointment.mockResolvedValue(null);

    const response = await request(app).post('/api/appointments/12/cancel');

    expect(response.status).toBe(404);
    expect(response.body.error).toContain('Changes require at least one hour of notice.');
    expect(cancelPatientAppointment).toHaveBeenCalledWith(7, 12);
  });

  test('forwards cancellation database errors to Express error handling', async () => {
    cancelPatientAppointment.mockRejectedValue(new Error('Database unavailable'));

    const response = await request(app).post('/api/appointments/12/cancel');

    expect(response.status).toBe(500);
    expect(cancelPatientAppointment).toHaveBeenCalledWith(7, 12);
  });
});

describe('Patient Appointment Rescheduling API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('rejects an invalid appointment ID with HTTP 400', async () => {
    const response = await request(app).patch('/api/appointments/invalid').send({
      appointmentDate: '2099-12-15',
      appointmentTime: '10:30',
    });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Invalid appointment ID.');
  });

  test('rejects a non-positive appointment ID with HTTP 400', async () => {
    const response = await request(app).patch('/api/appointments/0').send({
      appointmentDate: '2099-12-15',
      appointmentTime: '10:30',
    });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Invalid appointment ID.');
  });

  test('rejects a past appointment date with HTTP 400', async () => {
    const response = await request(app).patch('/api/appointments/12').send({
      appointmentDate: '2020-01-01',
      appointmentTime: '10:30',
    });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Invalid rescheduling information.');
    expect(response.body.details.appointmentDate).toBeDefined();
  });

  test('rejects an invalid appointment time with HTTP 400', async () => {
    const response = await request(app).patch('/api/appointments/12').send({
      appointmentDate: '2099-12-15',
      appointmentTime: '25:90',
    });

    expect(response.status).toBe(400);
    expect(response.body.details.appointmentTime).toBeDefined();
  });

  test('rejects unexpected rescheduling fields with HTTP 400', async () => {
    const response = await request(app).patch('/api/appointments/12').send({
      appointmentDate: '2099-12-15',
      appointmentTime: '10:30',
      doctorId: 5,
    });

    expect(response.status).toBe(400);
    expect(response.body.details.doctorId).toBeDefined();
  });

  test('reschedules a valid appointment with HTTP 200', async () => {
    const appointment = { appointmentId: 12, userId: 7, status: 'BOOKED' };
    reschedulePatientAppointment.mockResolvedValue(appointment);

    const response = await request(app).patch('/api/appointments/12').send({
      appointmentDate: '2099-12-15',
      appointmentTime: '10:30',
    });

    expect(response.status).toBe(200);
    expect(response.body.message).toBe('Appointment rescheduled successfully.');
    expect(response.body.appointment).toEqual(appointment);
    expect(reschedulePatientAppointment).toHaveBeenCalledWith(7, 12, '2099-12-15', '10:30');
  });

  test('returns HTTP 404 when appointment cannot be rescheduled', async () => {
    reschedulePatientAppointment.mockResolvedValue(null);
    const response = await request(app).patch('/api/appointments/12').send({
      appointmentDate: '2099-12-15',
      appointmentTime: '10:30',
    });
    expect(response.status).toBe(404);
  });

  test('forwards rescheduling model errors', async () => {
    reschedulePatientAppointment.mockRejectedValue(new Error('Database unavailable'));
    const response = await request(app).patch('/api/appointments/12').send({
      appointmentDate: '2099-12-15',
      appointmentTime: '10:30',
    });
    expect(response.status).toBe(500);
  });
});
