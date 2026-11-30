const { createNotification, getPreferences } = require('../models/Notification.model');
const pool = require('../models/db');
const PREFERENCE_FOR_TYPE = {
  'appointment.booked': 'appointmentAlerts',
  'appointment.rescheduled': 'appointmentAlerts',
  'appointment.cancelled': 'appointmentAlerts',
  'queue.called': 'queueAlerts',
};
async function lockPatient(client, userId) {
  const result = await client.query(
    "SELECT user_id FROM users WHERE user_id=$1 AND role='PATIENT' AND status='ACTIVE' AND deleted_at IS NULL FOR UPDATE",
    [userId],
  );
  return result.rows.length > 0;
}
async function notifyEvent({ type, userId, eventKey, message }, transactionClient) {
  const preference = PREFERENCE_FOR_TYPE[type];
  if (!preference) throw Error('Unknown notification event type: ' + type);
  if (!Number.isInteger(userId) || userId < 1 || !eventKey || !message)
    throw Error('notifyEvent needs userId, eventKey and message.');
  const client = transactionClient || (await pool.connect());
  try {
    if (!transactionClient) await client.query('BEGIN');
    let result;
    if (!(await lockPatient(client, userId))) result = { created: false, reason: 'inactive' };
    else if (!(await getPreferences(userId, client))[preference])
      result = { created: false, reason: 'disabled' };
    else {
      const notification = await createNotification({ userId, type, message, eventKey }, client);
      result = notification
        ? { created: true, notification }
        : { created: false, reason: 'duplicate' };
    }
    if (!transactionClient) await client.query('COMMIT');
    return result;
  } catch (error) {
    if (!transactionClient) await client.query('ROLLBACK');
    throw error;
  } finally {
    if (!transactionClient) client.release();
  }
}
async function notifyAppointment(client, appointment, type) {
  const { rows } = await client.query(
    'SELECT event_id FROM appointment_events WHERE appointment_id=$1 ORDER BY event_id DESC LIMIT 1',
    [appointment.appointmentId],
  );
  if (!rows.length) throw Error('Appointment event missing.');
  const label = {
    'appointment.booked': 'booked',
    'appointment.rescheduled': 'rescheduled',
    'appointment.cancelled': 'cancelled',
  }[type];
  return notifyEvent(
    {
      type,
      userId: appointment.userId,
      eventKey: 'appointment-event:' + rows[0].event_id,
      message: 'Your appointment has been ' + label + '. View My Appointments for details.',
    },
    client,
  );
}
module.exports = { notifyEvent, notifyAppointment, lockPatient, PREFERENCE_FOR_TYPE };
