'use strict';

const express = require('express');

const { requireAuth, requireRole } = require('../middlewares/auth.middleware');

const { validateAppointmentBooking } = require('../validators/appointmentBooking.validator');
const { validateAppointmentReschedule } = require('../validators/appointmentReschedule.validator');

const { createAppointment } = require('../models/AppointmentBooking.model');

const {
  getPatientAppointments,
  cancelPatientAppointment,
  reschedulePatientAppointment,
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
router.patch('/:id', async (req, res, next) => {
  try {
    const appointmentId = Number(req.params.id);

    if (!Number.isSafeInteger(appointmentId) || appointmentId <= 0 || appointmentId > 2147483647) {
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

    const appointment = await reschedulePatientAppointment(
      req.user.id,
      appointmentId,
      req.body.appointmentDate,
      req.body.appointmentTime,
    );

    if (!appointment) {
      return res.status(404).json({
        error: 'Appointment not found or cannot be rescheduled.',
      });
    }

    return res.status(200).json({
      message: 'Appointment rescheduled successfully.',
      appointment,
    });
  } catch (error) {
    return next(error);
  }
});

// POST /api/appointments/:id/cancel
router.post('/:id/cancel', async (req, res, next) => {
  try {
    const appointmentId = Number(req.params.id);

    if (!Number.isSafeInteger(appointmentId) || appointmentId <= 0 || appointmentId > 2147483647) {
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

    const appointment = await createAppointment(req.user.id, req.body);

    return res.status(201).json({
      message: 'Appointment booked successfully.',
      appointment,
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
