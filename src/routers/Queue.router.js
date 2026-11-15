const express = require('express');
const { getMyQueue } = require('../models/Queue.model');
const pool = require('../models/db');

const router = express.Router();

router.get('/me', async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role !== 'PATIENT') {
    return res.status(403).json({ error: 'Patient access required' });
  }
  if (!Number.isSafeInteger(req.user.id) || req.user.id < 1) {
    return res.status(401).json({ error: 'Authenticated patient id is missing' });
  }

  try {
    const { rows } = await pool.query('SELECT role, status FROM users WHERE user_id=$1', [
      req.user.id,
    ]);
    if (rows[0]?.role !== 'PATIENT' || rows[0]?.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'An active patient account is required' });
    }
    const ticket = await getMyQueue(req.user.id);
    return res.status(200).json({ ticket });
  } catch (error) {
    return next(error);
  }
});

// Do not return SQL details to the patient page.
// eslint-disable-next-line no-unused-vars
router.use((error, req, res, next) =>
  res.status(500).json({ error: 'Your queue is unavailable. Please try again.' }),
);

module.exports = router;
