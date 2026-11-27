'use strict';

const request = require('supertest');
const express = require('express');

jest.mock('../../src/middlewares/auth.middleware', () => ({
  requireAuth: (req, res, next) => {
    const auth = req.headers.authorization;

    if (!auth) {
      return res.status(401).json({
        error: 'Please log in to continue.',
      });
    }

    req.user = {
      id: 7,
      role: auth === 'Bearer admin' ? 'ADMIN' : 'PATIENT',
    };

    return next();
  },

  requireRole:
    (...allowedRoles) =>
    (req, res, next) => {
      if (!allowedRoles.includes(req.user.role)) {
        return res.status(403).json({
          error: 'You do not have permission to access this.',
        });
      }

      return next();
    },
}));

jest.mock('../../src/models/PatientProfile.model', () => ({
  getPatientProfile: jest.fn(),
  updatePatientProfile: jest.fn(),
}));

const {
  getPatientProfile,
  updatePatientProfile,
} = require('../../src/models/PatientProfile.model');

const patientProfileRouter = require('../../src/routers/PatientProfile.router');

const app = express();

app.use(express.json());
app.use('/api/patients', patientProfileRouter);

app.use((error, req, res, _next) => {
  void _next;

  return res.status(500).json({
    error: error.message,
  });
});

const patient = {
  userId: 7,
  fullName: 'Alex Tan',
  email: 'alex@example.com',
  phone: '91234567',
  role: 'PATIENT',
};

describe('Patient Profile API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET /api/patients/me', () => {
    test('rejects unauthenticated requests', async () => {
      const response = await request(app).get('/api/patients/me');

      expect(response.status).toBe(401);
      expect(getPatientProfile).not.toHaveBeenCalled();
    });

    test('rejects ADMIN users', async () => {
      const response = await request(app)
        .get('/api/patients/me')
        .set('Authorization', 'Bearer admin');

      expect(response.status).toBe(403);
      expect(getPatientProfile).not.toHaveBeenCalled();
    });

    test('returns the authenticated patient profile', async () => {
      getPatientProfile.mockResolvedValue(patient);

      const response = await request(app)
        .get('/api/patients/me')
        .set('Authorization', 'Bearer patient');

      expect(response.status).toBe(200);
      expect(response.body).toEqual(patient);
      expect(getPatientProfile).toHaveBeenCalledWith(7);
    });

    test('returns 404 when the patient does not exist', async () => {
      getPatientProfile.mockResolvedValue(null);

      const response = await request(app)
        .get('/api/patients/me')
        .set('Authorization', 'Bearer patient');

      expect(response.status).toBe(404);
    });

    test('handles database failures', async () => {
      getPatientProfile.mockRejectedValue(new Error('Database unavailable'));

      const response = await request(app)
        .get('/api/patients/me')
        .set('Authorization', 'Bearer patient');

      expect(response.status).toBe(500);
    });
  });

  describe('PATCH /api/patients/me', () => {
    test('rejects unauthenticated updates', async () => {
      const response = await request(app).patch('/api/patients/me').send({ fullName: 'Alex Tan' });

      expect(response.status).toBe(401);
      expect(updatePatientProfile).not.toHaveBeenCalled();
    });

    test('rejects ADMIN updates', async () => {
      const response = await request(app)
        .patch('/api/patients/me')
        .set('Authorization', 'Bearer admin')
        .send({ fullName: 'Alex Tan' });

      expect(response.status).toBe(403);
    });

    test('updates a valid patient profile', async () => {
      updatePatientProfile.mockResolvedValue(patient);

      const response = await request(app)
        .patch('/api/patients/me')
        .set('Authorization', 'Bearer patient')
        .send({
          fullName: 'Alex Tan',
          phone: '91234567',
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(patient);

      expect(updatePatientProfile).toHaveBeenCalledWith(7, {
        fullName: 'Alex Tan',
        phone: '91234567',
      });
    });

    test('rejects invalid phone numbers', async () => {
      const response = await request(app)
        .patch('/api/patients/me')
        .set('Authorization', 'Bearer patient')
        .send({ phone: '12345678' });

      expect(response.status).toBe(400);
      expect(updatePatientProfile).not.toHaveBeenCalled();
    });

    test('rejects role escalation attempts', async () => {
      const response = await request(app)
        .patch('/api/patients/me')
        .set('Authorization', 'Bearer patient')
        .send({ role: 'ADMIN' });

      expect(response.status).toBe(400);
      expect(updatePatientProfile).not.toHaveBeenCalled();
    });

    test('rejects empty updates', async () => {
      const response = await request(app)
        .patch('/api/patients/me')
        .set('Authorization', 'Bearer patient')
        .send({});

      expect(response.status).toBe(400);
    });

    test('returns 404 when the patient does not exist', async () => {
      updatePatientProfile.mockResolvedValue(null);

      const response = await request(app)
        .patch('/api/patients/me')
        .set('Authorization', 'Bearer patient')
        .send({ fullName: 'Alex Tan' });

      expect(response.status).toBe(404);
    });

    test('returns 409 for duplicate phone numbers', async () => {
      updatePatientProfile.mockRejectedValue({
        code: '23505',
      });

      const response = await request(app)
        .patch('/api/patients/me')
        .set('Authorization', 'Bearer patient')
        .send({ phone: '81234567' });

      expect(response.status).toBe(409);
    });

    test('handles unexpected database failures', async () => {
      updatePatientProfile.mockRejectedValue(new Error('Database unavailable'));

      const response = await request(app)
        .patch('/api/patients/me')
        .set('Authorization', 'Bearer patient')
        .send({ fullName: 'Alex Tan' });

      expect(response.status).toBe(500);
    });
  });
});
