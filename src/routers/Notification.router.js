const express = require('express');
const { requireAuth } = require('../middlewares/auth.middleware');
const {
  listForUser,
  countUnread,
  markRead,
  archive,
  getPreferences,
  savePreferences,
} = require('../models/Notification.model');

const router = express.Router();
const NOT_FOUND = { error: 'Notification not found.' };

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const archived = req.query.view === 'archived';
    const [notifications, unreadCount] = await Promise.all([
      listForUser(req.user.id, { archived }),
      countUnread(req.user.id),
    ]);
    return res.status(200).json({ unreadCount, notifications });
  } catch (error) {
    return next(error);
  }
});

router.get('/preferences', async (req, res, next) => {
  try {
    return res.status(200).json(await getPreferences(req.user.id));
  } catch (error) {
    return next(error);
  }
});

router.patch('/preferences', async (req, res, next) => {
  const body = req.body || {};
  const keys = ['appointmentAlerts', 'queueAlerts'];
  const invalid = keys.filter((key) => key in body && typeof body[key] !== 'boolean');
  if (invalid.length > 0 || !keys.some((key) => key in body)) {
    return res
      .status(400)
      .json({ error: 'Send appointmentAlerts and/or queueAlerts as true or false.' });
  }
  try {
    const current = await getPreferences(req.user.id);
    return res.status(200).json(await savePreferences(req.user.id, { ...current, ...body }));
  } catch (error) {
    return next(error);
  }
});

router.patch('/:id/read', async (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'Invalid notification ID.' });
  }
  try {
    const notification = await markRead(id, req.user.id);
    return notification ? res.status(200).json(notification) : res.status(404).json(NOT_FOUND);
  } catch (error) {
    return next(error);
  }
});

router.patch('/:id/archive', async (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'Invalid notification ID.' });
  }
  try {
    const notification = await archive(id, req.user.id);
    return notification ? res.status(200).json(notification) : res.status(404).json(NOT_FOUND);
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
