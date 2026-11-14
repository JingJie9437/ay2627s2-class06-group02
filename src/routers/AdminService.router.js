
const express = require('express');
const { createService } = require('../models/Service.model');

const router = express.Router();

// Requires req.user to be set by VERIFIED
// authentication middleware from Member 5.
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

// POST /api/admin/services
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const { name, description, duration_minutes } = req.body;

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 100
    ) {
      return res.status(400).json({
        error: 'Enter a valid service name (1–100 characters).'
      });
    }

    if (
      !Number.isInteger(duration_minutes) ||
      duration_minutes <= 0
    ) {
      return res.status(400).json({
        error: 'Duration must be a positive whole number.'
      });
    }

    if (
      description != null &&
      typeof description !== 'string'
    ) {
      return res.status(400).json({
        error: 'Description must be text.'
      });
    }

    const service = await createService(
      name.trim(),
      description?.trim() || '',
      duration_minutes
    );

    return res.status(201).json(service);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        error: 'Service name already exists.'
      });
    }

    next(error);
  }
});

module.exports = router;
