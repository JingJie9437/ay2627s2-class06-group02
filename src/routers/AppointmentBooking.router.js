'use strict';

const express = require('express');

const { requireAuth, requireRole } = require('../middlewares/auth.middleware');

const { validateAppointmentBooking } = require('../validators/appointmentBooking.validator');
const { validateAppointmentReschedule } = require('../validators/appointmentReschedule.validator');

const {
  getPatientAppointments,
  cancelPatientAppointment,
} = require('../models/AppointmentManagement.model');

const router = express.Router();

router.use(requireAuth);
router.use(requireRole('PATIENT'));

// GET /api/appointments/me
router.get('/me', async (req, res, next) => {
  try {
    const appointments = await getPatientAppointments(req.user.id);

    return res.status(200).json(appointments);
  } catch (error) {
    return next(error);
  }
});

// PATCH /api/appointments/:id
// Rescheduling is disabled until doctor availability checks are integrated.
router.patch('/:id', async (req, res, next) => {
  try {
    const appointmentId = Number(req.params.id);

    if (!Number.isSafeInteger(appointmentId) || appointmentId <= 0) {
      return res.status(400).json({
        error: 'Invalid appointment ID.',
      });
    }

    const validation = validateAppointmentReschedule(req.body);

    if (!validation.valid) {
      return res.status(400).json({
        error: 'Invalid rescheduling information.',
        details: validation.errors,
      });
    }

    return res.status(503).json({
      error: 'Appointment rescheduling is not available yet.',
      details: 'Doctor availability validation has not been integrated.',
    });
  } catch (error) {
    return next(error);
  }
});

// POST /api/appointments/:id/cancel
router.post('/:id/cancel', async (req, res, next) => {
  try {
    const appointmentId = Number(req.params.id);

    if (!Number.isSafeInteger(appointmentId) || appointmentId <= 0) {
      return res.status(400).json({
        error: 'Invalid appointment ID.',
      });
    }

    const appointment = await cancelPatientAppointment(req.user.id, appointmentId);

    if (!appointment) {
      return res.status(404).json({
        error: 'Appointment not found or cannot be cancelled.',
      });
    }

    return res.status(200).json({
      message: 'Appointment cancelled successfully.',
      appointment,
    });
  } catch (error) {
    return next(error);
  }
});

// POST /api/appointments
router.post('/', async (req, res, next) => {
  try {
    const validation = validateAppointmentBooking(req.body);

    if (!validation.valid) {
      return res.status(400).json({
        error: 'Invalid appointment information.',
        details: validation.errors,
      });
    }

    // Booking remains disabled until Member 1's
    // service and scheduling data are integrated.
    return res.status(503).json({
      error: 'Appointment booking is not available yet.',
      details: 'Doctor availability and service validation have not been integrated.',
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
