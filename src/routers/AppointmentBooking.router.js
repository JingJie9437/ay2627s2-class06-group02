'use strict';

const express = require('express');

const { requireAuth, requireRole } = require('../middlewares/auth.middleware');

const { validateAppointmentBooking } = require('../validators/appointmentBooking.validator');

const router = express.Router();

router.use(requireAuth);
router.use(requireRole('PATIENT'));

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
