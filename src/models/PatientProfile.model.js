'use strict';

const pool = require('./db');

const PROFILE_COLUMNS = `
  user_id AS "userId",
  full_name AS "fullName",
  email,
  phone,
  preferred_language AS "preferredLanguage",
  TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS "dateOfBirth",
  role,
  CASE WHEN EXISTS (SELECT 1 FROM patient_profile_photos p WHERE p.user_id = users.user_id)
       THEN '/api/patients/me/photo' ELSE NULL END AS "photoUrl"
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

module.exports.getPatientPhoto = async function getPatientPhoto(userId) {
  const { rows } = await pool.query(
    `SELECT p.image_data AS data, p.content_type AS "contentType"
     FROM patient_profile_photos p JOIN users u USING (user_id)
     WHERE u.user_id = $1 AND u.role = 'PATIENT' AND u.status = 'ACTIVE'`,
    [userId],
  );
  return rows[0] || null;
};

module.exports.savePatientPhoto = async function savePatientPhoto(userId, data, contentType) {
  const { rowCount } = await pool.query(
    `INSERT INTO patient_profile_photos (user_id, image_data, content_type)
     SELECT user_id, $2::bytea, $3 FROM users
     WHERE user_id = $1 AND role = 'PATIENT' AND status = 'ACTIVE'
     FOR UPDATE
     ON CONFLICT (user_id) DO UPDATE SET image_data = EXCLUDED.image_data,
       content_type = EXCLUDED.content_type, updated_at = clock_timestamp()`,
    [userId, data, contentType],
  );
  return rowCount === 1;
};

module.exports.deletePatientPhoto = async function deletePatientPhoto(userId) {
  await pool.query(
    `DELETE FROM patient_profile_photos p USING users u
     WHERE p.user_id = u.user_id AND u.user_id = $1 AND u.role = 'PATIENT' AND u.status = 'ACTIVE'`,
    [userId],
  );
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

  if (Object.hasOwn(updates, 'preferredLanguage')) {
    values.push(updates.preferredLanguage);
    fields.push(`preferred_language = $${values.length}`);
  }

  if (Object.hasOwn(updates, 'dateOfBirth')) {
    values.push(updates.dateOfBirth);
    fields.push(`date_of_birth = $${values.length}`);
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
