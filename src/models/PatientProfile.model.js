'use strict';

const pool = require('./db');

const PROFILE_COLUMNS = `
  user_id AS "userId",
  full_name AS "fullName",
  email,
  phone,
  role
`;

module.exports.getPatientProfile = async function getPatientProfile(userId) {
  const { rows } = await pool.query(
    `SELECT ${PROFILE_COLUMNS}
     FROM users
     WHERE user_id = $1
       AND role = 'PATIENT'
       AND status = 'ACTIVE'`,
    [userId],
  );

  return rows[0] || null;
};

module.exports.updatePatientProfile = async function updatePatientProfile(userId, updates) {
  const fields = [];
  const values = [];

  if (Object.hasOwn(updates, 'fullName')) {
    values.push(updates.fullName.trim());
    fields.push(`full_name = $${values.length}`);
  }

  if (Object.hasOwn(updates, 'phone')) {
    values.push(updates.phone.trim());
    fields.push(`phone = $${values.length}`);
  }

  if (fields.length === 0) {
    return null;
  }

  values.push(userId);

  const { rows } = await pool.query(
    `UPDATE users
     SET ${fields.join(', ')}
     WHERE user_id = $${values.length}
       AND role = 'PATIENT'
       AND status = 'ACTIVE'
     RETURNING ${PROFILE_COLUMNS}`,
    values,
  );

  return rows[0] || null;
};
