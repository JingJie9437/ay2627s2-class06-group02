
const express = require('express');

const router = express.Router();

// Temporary endpoint to verify the booking API
router.get('/test', (req, res) => {
  res.status(200).json({
    message: 'Appointment Booking API is working'
  });
});

module.exports = router;
