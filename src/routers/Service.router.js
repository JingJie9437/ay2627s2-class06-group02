
const express = require('express');
const router = express.Router();

const {
  getActiveServices
} = require('../models/Service.model');

// GET /api/services
// Retrieve all active clinic services for patient booking.
router.get('/', async (req, res, next) => {
  try {
    const services = await getActiveServices();
    res.status(200).json(services);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
