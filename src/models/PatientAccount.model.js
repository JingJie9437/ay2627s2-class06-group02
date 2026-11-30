'use strict';
const pool = require('./db');
const bcrypt = require('bcryptjs');
const { randomBytes } = require('crypto');

function conflict(message) {
  const error = new Error(message);
  error.status = 409;
  return error;
}

module.exports.deletePatientAccount = async (userId, verifiedHash) => {
  const unusableHash = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const user = (
      await client.query(
        `SELECT password_hash, role, status, deleted_at,
      locked_until > clock_timestamp() AS locked FROM users WHERE user_id=$1 FOR UPDATE`,
        [userId],
      )
    ).rows[0];
    if (
      !user ||
      user.role !== 'PATIENT' ||
      user.status !== 'ACTIVE' ||
      user.deleted_at ||
      user.locked ||
      user.password_hash !== verifiedHash
    ) {
      throw conflict('Your account changed. Please sign in again before deleting it.');
    }
    // Match booking's patient -> doctor -> appointment lock order.
    await client.query(
      `SELECT doctor_id FROM doctors WHERE doctor_id IN
      (SELECT doctor_id FROM appointments WHERE user_id=$1 AND status IN ('BOOKED','CHECKED_IN'))
      ORDER BY doctor_id FOR UPDATE`,
      [userId],
    );
    await client.query(
      'SELECT appointment_id FROM appointments WHERE user_id=$1 ORDER BY appointment_id FOR UPDATE',
      [userId],
    );
    const now = (await client.query('SELECT clock_timestamp()::text AS now')).rows[0].now;
    const blocked = await client.query(
      `SELECT 1 FROM appointments WHERE user_id=$1 AND
      (status='CHECKED_IN' OR (status='BOOKED' AND starts_at < $2::timestamptz + INTERVAL '1 hour'
      AND COALESCE(ends_at, starts_at + INTERVAL '1 day') > $2::timestamptz)) LIMIT 1`,
      [userId, now],
    );
    if (blocked.rows.length)
      throw conflict(
        'Account deletion is unavailable during an active visit or within one hour of an upcoming appointment.',
      );
    await client.query(
      `UPDATE appointments SET status='CANCELLED' WHERE user_id=$1 AND status='BOOKED'
      AND starts_at >= $2::timestamptz + INTERVAL '1 hour'`,
      [userId, now],
    );
    await client.query('DELETE FROM notifications WHERE user_id=$1', [userId]);
    await client.query('DELETE FROM notification_preferences WHERE user_id=$1', [userId]);
    await client.query('DELETE FROM patient_profile_photos WHERE user_id=$1', [userId]);
    await client.query(
      `UPDATE users SET full_name='Deleted patient', email=NULL, phone=NULL,
      date_of_birth=NULL, preferred_language='en', password_hash=$2, status='SUSPENDED',
      failed_login_count=0, locked_until=NULL, deleted_at=clock_timestamp() WHERE user_id=$1`,
      [userId, unusableHash],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};
