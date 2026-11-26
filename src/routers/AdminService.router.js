
const express = require('express');
const { isServiceDuration } = require('../validators/serviceDuration.validator');
const {
  parseDatabaseId
} = require('../validators/databaseInteger.validator');
const {
  getAllServices,
  createService,
  updateService,
  deactivateService
} = require('../models/Service.model');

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

 // GET /api/admin/services
 router.get('/', requireAdmin, async (req, res, next) => {
   try {
     const services = await getAllServices();

     return res.status(200).json(services);
   } catch (error) {
     next(error);
   }
 });

// POST /api/admin/services
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const { name, description, duration_minutes } = req.body || {};

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 100
    ) {
      return res.status(400).json({
        error: 'Enter a valid service name (1–100 characters).'
      });
    }

    if (!isServiceDuration(duration_minutes)) {
      return res.status(400).json({
        error: 'Choose a duration of 15, 30, 45 or 60 minutes.'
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


router.patch('/:id', requireAdmin, async (req, res, next) => {
  try {
    const serviceId = parseDatabaseId(req.params.id);

    if (serviceId === null) {
      return res.status(400).json({
        error: 'Invalid service ID.'
      });
    }

    const body = req.body || {};

    // DEACTIVATE SERVICE
    if (Object.prototype.hasOwnProperty.call(body, 'is_active')) {
      // Only allow an explicit deactivation request.
      if (
        body.is_active !== false ||
        Object.keys(body).length !== 1
      ) {
        return res.status(400).json({
          error: 'Invalid deactivation request.'
        });
      }

      const service = await deactivateService(serviceId);

      if (!service) {
        return res.status(404).json({
          error: 'Service not found.'
        });
      }

      return res.status(200).json(service);
    }

    // EDIT SERVICE
    const { name, description, duration_minutes } = body;

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 100
    ) {
      return res.status(400).json({
        error: 'Enter a valid service name (1-100 characters).'
      });
    }

    if (description != null && typeof description !== 'string') {
      return res.status(400).json({
        error: 'Description must be text.'
      });
    }

    if (!isServiceDuration(duration_minutes)) {
      return res.status(400).json({
        error: 'Choose a duration of 15, 30, 45 or 60 minutes.'
      });
    }

    const service = await updateService(
      serviceId,
      name.trim(),
      description?.trim() || '',
      duration_minutes
    );

    if (!service) {
      return res.status(404).json({
        error: 'Service not found.'
      });
    }

    return res.status(200).json(service);

  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        error: 'Service name already exists.'
      });
    }

    // Booking conflict or missing appointment data.
    if (error.status === 409 || error.status === 503) {
      return res.status(error.status).json({
        error: error.message
      });
    }

    next(error);
  }
});


module.exports = router;
