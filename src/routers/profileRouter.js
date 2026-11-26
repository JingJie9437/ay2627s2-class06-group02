const express = require('express');
const { requireAuth } = require('../middlewares/auth.middleware');
const { getUserById, updateUserProfile } = require('../models/userModel');

const router = express.Router();

// Existing test endpoint
router.get('/test', (req, res) => {
  res.status(200).json({
    message: 'Patient Profile API is working',
  });
});

// Retrieve the authenticated patient's profile
router.get('/me', requireAuth, async (req, res) => {
  try {
    if (req.user.role !== 'PATIENT') {
      return res.status(403).json({
        error: 'Patient access only',
      });
    }

    const user = await getUserById(req.user.id);

    if (!user) {
      return res.status(404).json({
        error: 'Patient not found',
      });
    }

    return res.status(200).json(user);
  } catch {
    return res.status(500).json({
      error: 'Failed to retrieve patient profile',
    });
  }
});

// Update the authenticated patient's profile
router.put('/me', requireAuth, async (req, res) => {
  try {
    if (req.user.role !== 'PATIENT') {
      return res.status(403).json({
        error: 'Patient access only',
      });
    }

    const { fullName, phone } = req.body;

    const updatedUser = await updateUserProfile(req.user.id, fullName, phone);

    if (!updatedUser) {
      return res.status(404).json({
        error: 'Patient not found',
      });
    }

    return res.status(200).json(updatedUser);
  } catch (error) {
    if (
      error.message === 'Invalid full name' ||
      error.message === 'Invalid Singapore mobile number'
    ) {
      return res.status(400).json({
        error: error.message,
      });
    }

    return res.status(500).json({
      error: 'Failed to update patient profile',
    });
  }
});

module.exports = router;
