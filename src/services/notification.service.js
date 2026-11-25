const { createNotification, getPreferences } = require('../models/Notification.model');

const PREFERENCE_FOR_TYPE = {
  'appointment.booked': 'appointmentAlerts',
  'appointment.rescheduled': 'appointmentAlerts',
  'appointment.cancelled': 'appointmentAlerts',
  'queue.called': 'queueAlerts',
};

async function notifyEvent({ type, userId, eventKey, message }) {
  const preference = PREFERENCE_FOR_TYPE[type];
  if (!preference) {
    throw new Error(`Unknown notification event type: ${type}`);
  }
  if (!Number.isInteger(userId) || !eventKey || !message) {
    throw new Error('notifyEvent needs userId, eventKey and message.');
  }

  const preferences = await getPreferences(userId);
  if (!preferences[preference]) {
    return { created: false, reason: 'disabled' };
  }

  const notification = await createNotification({ userId, type, message, eventKey });
  return notification ? { created: true, notification } : { created: false, reason: 'duplicate' };
}

module.exports = { notifyEvent, PREFERENCE_FOR_TYPE };
