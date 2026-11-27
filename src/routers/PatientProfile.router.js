'use strict';

const express = require('express');

const { requireAuth, requireRole } = require('../middlewares/auth.middleware');

const {
  getPatientProfile,
  updatePatientProfile,
  getPatientPhoto,
  savePatientPhoto,
  deletePatientPhoto,
} = require('../models/PatientProfile.model');
const { validateProfilePhoto } = require('../validators/profilePhoto.validator');

const { validatePatientProfile } = require('../validators/patientProfile.validator');

const router = express.Router();

router.use(requireAuth);
router.use(requireRole('PATIENT'));

router.get('/me/photo', async (req, res, next) => {
  try {
    const photo = await getPatientPhoto(req.user.id);
    res.set('Cache-Control', 'no-store');
    if (!photo) return res.status(404).json({ error: 'No profile photo uploaded.' });
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    return res.type(photo.contentType).send(photo.data);
  } catch (error) {
    return next(error);
  }
});

const readPhoto = express.raw({ type: ['image/jpeg', 'image/png'], limit: '512kb' });
router.put(
  '/me/photo',
  (req, res, next) => {
    readPhoto(req, res, (error) => {
      if (error?.status === 413)
        return res.status(413).json({ error: 'The prepared photo must be no larger than 512 KB.' });
      return next(error);
    });
  },
  async (req, res, next) => {
    const contentType = req.get('Content-Type')?.split(';')[0].toLowerCase();
    const error = validateProfilePhoto(req.body, contentType);
    if (error) return res.status(400).json({ error });
    try {
      if (!(await savePatientPhoto(req.user.id, req.body, contentType)))
        return res.status(404).json({ error: 'Patient profile not found.' });
      res.set('Cache-Control', 'no-store');
      return res.json({ photoUrl: '/api/patients/me/photo', message: 'Profile photo updated.' });
    } catch (error) {
      return next(error);
    }
  },
);

router.delete('/me/photo', async (req, res, next) => {
  try {
    await deletePatientPhoto(req.user.id);
    return res.json({ photoUrl: null, message: 'Profile photo removed.' });
  } catch (error) {
    return next(error);
  }
});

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
