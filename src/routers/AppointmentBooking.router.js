'use strict';

const { isPositiveDatabaseInteger } = require('../validators/databaseInteger.validator');

const express = require('express');

const { requireAuth, requireRole } = require('../middlewares/auth.middleware');

const { validateAppointmentBooking } = require('../validators/appointmentBooking.validator');
const { validateAppointmentReschedule } = require('../validators/appointmentReschedule.validator');

const { createAppointment } = require('../models/AppointmentBooking.model');
const { getAvailableAppointmentSlots } = require('../models/AppointmentSlots.model');

const {
  getPatientAppointments,
  getPatientAppointmentHistory,
  cancelPatientAppointment,
  reschedulePatientAppointment,
} = require('../models/AppointmentManagement.model');

const router = express.Router();

router.use(requireAuth);
router.use(requireRole('PATIENT'));

router.get('/availability', async (req, res, next) => {
  const serviceId = Number(req.query.serviceId);
  const doctorId = Number(req.query.doctorId);
  const appointmentId =
    req.query.appointmentId === undefined ? null : Number(req.query.appointmentId);
  if (!isPositiveDatabaseInteger(serviceId) || !isPositiveDatabaseInteger(doctorId)) {
    return res.status(400).json({ error: 'Select a valid service and doctor.' });
  }
  if (appointmentId !== null && !isPositiveDatabaseInteger(appointmentId)) {
    return res.status(400).json({ error: 'Invalid appointment ID.' });
  }
  try {
    res.set('Cache-Control', 'no-store');
    return res.json(
      await getAvailableAppointmentSlots(req.user.id, serviceId, doctorId, appointmentId),
    );
  } catch (error) {
    return next(error);
  }
});

// GET /api/appointments/me
router.get('/me', async (req, res, next) => {
  try {
    const appointments = await getPatientAppointments(req.user.id);

    return res.status(200).json(appointments);
  } catch (error) {
    return next(error);
  }
});

router.get('/:id/history', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!isPositiveDatabaseInteger(id))
    return res.status(400).json({ error: 'Invalid appointment ID.' });
  try {
    const history = await getPatientAppointmentHistory(req.user.id, id);
    if (history === null) return res.status(404).json({ error: 'Appointment not found.' });
    res.set('Cache-Control', 'no-store');
    return res.json(history);
  } catch (error) {
    return next(error);
  }
});

// PATCH /api/appointments/:id
router.patch('/:id', async (req, res, next) => {
  try {
    const appointmentId = Number(req.params.id);

    if (!isPositiveDatabaseInteger(appointmentId)) {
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
        error:
          'Appointment not found or cannot be rescheduled. Changes require at least one hour of notice.',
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

    if (!isPositiveDatabaseInteger(appointmentId)) {
      return res.status(400).json({
        error: 'Invalid appointment ID.',
      });
    }

    const appointment = await cancelPatientAppointment(req.user.id, appointmentId);

    if (!appointment) {
      return res.status(404).json({
        error:
          'Appointment not found or cannot be cancelled. Changes require at least one hour of notice.',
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
