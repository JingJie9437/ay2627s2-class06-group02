const express = require('express');
const { getMyQueue } = require('../models/Queue.model');

const router = express.Router();

router.get('/me', (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role !== 'PATIENT') {
    return res.status(403).json({ error: 'Patient access required' });
  }
  if (!req.user.user_id) {
    return res.status(401).json({ error: 'Authenticated patient id is missing' });
  }

  getMyQueue(req.user.user_id)
    .then((ticket) => res.status(200).json({ ticket }))
    .catch(next);
});

module.exports = router;
