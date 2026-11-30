const pool = require('./db');

const COLUMNS = `notification_id AS "id", type, message, is_read AS "isRead",
  is_archived AS "isArchived", created_at AS "createdAt"`;

module.exports.createNotification = async function createNotification(
  { userId, type, message, eventKey },
  client = pool,
) {
  const { rows } = await client.query(
    `INSERT INTO notifications (user_id, type, message, event_key)
     SELECT user_id,$2,$3,$4 FROM users WHERE user_id=$1
       AND role='PATIENT' AND status='ACTIVE' AND deleted_at IS NULL FOR UPDATE
     ON CONFLICT (user_id, event_key) DO NOTHING
     RETURNING ${COLUMNS}`,
    [userId, type, message, eventKey],
  );
  return rows[0] || null;
};

module.exports.listForUser = async function listForUser(userId, { archived = false } = {}) {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS} FROM notifications
     WHERE user_id = $1 AND is_archived = $2
     ORDER BY created_at DESC, notification_id DESC`,
    [userId, archived],
  );
  return rows;
};

module.exports.countUnread = async function countUnread(userId) {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS count FROM notifications
     WHERE user_id = $1 AND is_read = FALSE AND is_archived = FALSE`,
    [userId],
  );
  return rows[0].count;
};

module.exports.markRead = async function markRead(id, userId) {
  const { rows } = await pool.query(
    `UPDATE notifications SET is_read = TRUE
     WHERE notification_id = $1 AND user_id = $2
     RETURNING ${COLUMNS}`,
    [id, userId],
  );
  return rows[0] || null;
};

module.exports.archive = async function archive(id, userId) {
  const { rows } = await pool.query(
    `UPDATE notifications SET is_archived = TRUE, is_read = TRUE
     WHERE notification_id = $1 AND user_id = $2
     RETURNING ${COLUMNS}`,
    [id, userId],
  );
  return rows[0] || null;
};

module.exports.getPreferences = async function getPreferences(userId, client = pool) {
  const { rows } = await client.query(
    `SELECT appointment_alerts AS "appointmentAlerts", queue_alerts AS "queueAlerts"
     FROM notification_preferences WHERE user_id = $1`,
    [userId],
  );
  return rows[0] || { appointmentAlerts: true, queueAlerts: true };
};

module.exports.savePreferences = async function (userId, prefs) {
  const { rows } = await pool.query(
    `INSERT INTO notification_preferences(user_id,appointment_alerts,queue_alerts)
 SELECT user_id,COALESCE($2,true),COALESCE($3,true) FROM users
 WHERE user_id=$1 AND role='PATIENT' AND status='ACTIVE' AND deleted_at IS NULL FOR UPDATE
 ON CONFLICT(user_id) DO UPDATE SET
 appointment_alerts=COALESCE($2,notification_preferences.appointment_alerts),
 queue_alerts=COALESCE($3,notification_preferences.queue_alerts),updated_at=clock_timestamp()
 RETURNING appointment_alerts AS "appointmentAlerts",queue_alerts AS "queueAlerts"`,
    [userId, prefs.appointmentAlerts ?? null, prefs.queueAlerts ?? null],
  );
  return rows[0] || null;
};
