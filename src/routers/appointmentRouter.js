const express = require('express');
const { requireAuth } = require('../middlewares/auth.middleware');
const { createAppointment } = require('../models/appointmentModel');

const router = express.Router();

// Existing test endpoint
router.get('/test', (req, res) => {
  res.status(200).json({
    message: 'Appointment Booking API is working',
  });
});

// Create an appointment for the authenticated patient
router.post('/', requireAuth, async (req, res) => {
  if (req.user.role !== 'PATIENT') {
    return res.status(403).json({
      error: 'Patient access only',
    });
  }

  const { serviceId, doctorId, date, time } = req.body;

  try {
    const appointment = await createAppointment(req.user.id, serviceId, doctorId, date, time);

    return res.status(201).json(appointment);
  } catch (error) {
    if (
      error.message === 'Invalid user, service, or doctor ID' ||
      error.message === 'Invalid appointment date' ||
      error.message === 'Invalid appointment time' ||
      error.message === 'Cannot book an appointment in the past'
    ) {
      return res.status(400).json({
        error: error.message,
      });
    }

    if (error.message === 'This appointment slot is already booked') {
      return res.status(409).json({
        error: error.message,
      });
    }

    return res.status(500).json({
      error: 'Failed to create appointment',
    });
  }
});

module.exports = router;
