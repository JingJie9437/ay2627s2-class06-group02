'use strict';

const express = require('express');

const { requireAuth, requireRole } = require('../middlewares/auth.middleware');

const { getPatientProfile, updatePatientProfile } = require('../models/PatientProfile.model');

const { validatePatientProfile } = require('../validators/patientProfile.validator');

const router = express.Router();

router.use(requireAuth);
router.use(requireRole('PATIENT'));

router.get('/me', async (req, res, next) => {
  try {
    const profile = await getPatientProfile(req.user.id);

    if (!profile) {
      return res.status(404).json({
        error: 'Patient profile not found.',
      });
    }

    return res.status(200).json(profile);
  } catch (error) {
    return next(error);
  }
});

router.patch('/me', async (req, res, next) => {
  try {
    const validation = validatePatientProfile(req.body);

    if (!validation.valid) {
      return res.status(400).json({
        error: 'Invalid profile information.',
        details: validation.errors,
      });
    }

    const profile = await updatePatientProfile(req.user.id, req.body);

    if (!profile) {
      return res.status(404).json({
        error: 'Patient profile not found.',
      });
    }

    return res.status(200).json(profile);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        error: 'This phone number is already registered.',
      });
    }

    return next(error);
  }
});

module.exports = router;
