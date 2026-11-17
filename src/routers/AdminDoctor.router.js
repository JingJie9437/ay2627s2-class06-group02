
const express = require('express');

const {
  getAllDoctors,
  createDoctor,
  updateDoctor,
  deactivateDoctor
} = require('../models/Doctor.model');

const router = express.Router();

// Requires verified authentication middleware
// to populate req.user before this router.
function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: 'Please log in first.'
    });
  }

  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({
      error: 'Admin access only.'
    });
  }

  next();
}

// GET /api/admin/doctors
router.get('/', requireAdmin, async (req, res, next) => {
  try {
    const doctors = await getAllDoctors();
    return res.status(200).json(doctors);
  } catch (error) {
    next(error);
  }
});

// POST /api/admin/doctors
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const { name, specialisation } = req.body || {};

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 100
    ) {
      return res.status(400).json({
        error: 'Enter a valid doctor name (1-100 characters).'
      });
    }

    if (
      typeof specialisation !== 'string' ||
      !specialisation.trim() ||
      specialisation.trim().length > 100
    ) {
      return res.status(400).json({
        error: 'Enter a valid specialisation (1-100 characters).'
      });
    }

    const doctor = await createDoctor(
      name.trim(),
      specialisation.trim()
    );

    return res.status(201).json(doctor);
  } catch (error) {
    next(error);
  }
});


 // PATCH /api/admin/doctors/:id
router.patch('/:id', requireAdmin, async (req, res, next) => {
  try {
    const doctorId = Number(req.params.id);

    if (!Number.isSafeInteger(doctorId) || doctorId <= 0) {
      return res.status(400).json({
        error: 'Invalid doctor ID.'
      });
    }

    const body = req.body || {};

    // DEACTIVATE DOCTOR
    if (Object.prototype.hasOwnProperty.call(body, 'is_active')) {
    if (
        body.is_active !== false ||
        Object.keys(body).length !== 1
    ) {
        return res.status(400).json({
        error: 'Invalid deactivation request.'
        });
    }

    const doctor = await deactivateDoctor(doctorId);

    if (!doctor) {
        return res.status(404).json({
        error: 'Doctor not found.'
        });
    }

    return res.status(200).json(doctor);
    }

    const { name, specialisation } = req.body || {};

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 100
    ) {
      return res.status(400).json({
        error: 'Enter a valid doctor name (1-100 characters).'
      });
    }

    if (
      typeof specialisation !== 'string' ||
      !specialisation.trim() ||
      specialisation.trim().length > 100
    ) {
      return res.status(400).json({
        error: 'Enter a valid specialisation (1-100 characters).'
      });
    }

    const doctor = await updateDoctor(
      doctorId,
      name.trim(),
      specialisation.trim()
    );

    if (!doctor) {
      return res.status(404).json({
        error: 'Doctor not found.'
      });
    }

    return res.status(200).json(doctor);

    } catch (error) {
    if (error.status === 409 || error.status === 503) {
        return res.status(error.status).json({
        error: error.message
        });
    }

    next(error);
    }
});


module.exports = router;
