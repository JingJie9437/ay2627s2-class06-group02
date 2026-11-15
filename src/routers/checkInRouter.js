const express = require('express');
const pool = require('../models/db');
const { requireAuth } = require('../middlewares/auth.middleware');
const { listTodayAppointments, checkInAppointment } = require('../models/checkInModel');

const router = express.Router();
async function requireStaff(req, res, next) {
  if (!Number.isSafeInteger(req.user.id) || req.user.id < 1 || req.user.role !== 'STAFF') {
    return res.status(403).json({ error: 'Staff access is required.' });
  }
  try {
    const { rows } = await pool.query('SELECT role, status FROM users WHERE user_id = $1', [
      req.user.id,
    ]);
    if (rows[0]?.role !== 'STAFF' || rows[0]?.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Staff access is required.' });
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

router.get('/admin/check-in/appointments', requireAuth, requireStaff, async (req, res, next) => {
  try {
    return res.json({ appointments: await listTodayAppointments() });
  } catch (error) {
    return next(error);
  }
});

router.post('/appointments/:id/check-in', requireAuth, requireStaff, async (req, res, next) => {
  if (!/^[1-9]\d*$/.test(req.params.id)) {
    return res.status(400).json({ error: 'Enter a valid appointment ID.' });
  }
  try {
    const ticket = await checkInAppointment(Number(req.params.id));
    return res.status(201).json({ ticket });
  } catch (error) {
    return next(error);
  }
});

// Avoid returning SQL details for unexpected database failures.
// eslint-disable-next-line no-unused-vars
router.use((error, req, res, next) => {
  const status = error.status || 500;
  return res.status(status).json({
    error: status < 500 ? error.message : 'Check-in is unavailable. Please try again.',
  });
});

module.exports = router;
