const express = require('express');

const { getActiveDoctors, getDoctorsByService } = require('../models/Doctor.model');
const { parseDatabaseId } = require('../validators/databaseInteger.validator');

const router = express.Router();

// GET /api/doctors
// GET /api/doctors?serviceId=1
router.get('/', async (req, res, next) => {
  try {
    const { serviceId } = req.query;

    if (serviceId !== undefined) {
      const id = parseDatabaseId(serviceId);

      if (id === null) {
        return res.status(400).json({
          error: 'Invalid service ID.',
        });
      }

      const doctors = await getDoctorsByService(id);
      return res.status(200).json(doctors);
    }

    const doctors = await getActiveDoctors();
    return res.status(200).json(doctors);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
