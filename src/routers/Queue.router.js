const express = require('express');
const { getMyQueue } = require('../models/Queue.model');

const router = express.Router();

function getAuthenticatedUserId(user) {
  if (!user) return null;
  const id = user.id ?? user.user_id ?? user.sub;
  return Number.isSafeInteger(Number(id)) && Number(id) > 0 ? Number(id) : null;
}

function getAuthenticatedRole(user) {
  if (!user) return null;
  return String(user.role || user.userRole || '').toUpperCase();
}

router.get('/me', (req, res, next) => {
  const userId = getAuthenticatedUserId(req.user);
  const role = getAuthenticatedRole(req.user);

  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (role !== 'PATIENT') {
    return res.status(403).json({ error: 'Patient access required' });
  }
  if (!userId) {
    return res.status(401).json({ error: 'Authenticated patient id is missing' });
  }

  getMyQueue(userId)
    .then((ticket) => res.status(200).json({ ticket }))
    .catch(next);
});

module.exports = router;
