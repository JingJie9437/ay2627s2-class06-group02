const pool = require('./db');

// Retrieve a patient's profile by user ID
async function getUserById(userId) {
  const { rows } = await pool.query(
    `SELECT user_id AS id, full_name AS "fullName", email, phone, role
     FROM users
     WHERE user_id = $1 AND role = 'PATIENT'`,
    [userId],
  );

  return rows[0] || null;
}

// Update a patient's name and phone number
async function updateUserProfile(userId, fullName, phone) {
  if (typeof fullName !== 'string' || !fullName.trim() || fullName.trim().length > 100) {
    throw new Error('Invalid full name');
  }

  if (typeof phone !== 'string' || !/^[89]\d{7}$/.test(phone.trim())) {
    throw new Error('Invalid Singapore mobile number');
  }

  const { rows } = await pool.query(
    `UPDATE users
     SET full_name = $1, phone = $2
     WHERE user_id = $3 AND role = 'PATIENT'
     RETURNING user_id AS id, full_name AS "fullName", email, phone, role`,
    [fullName.trim(), phone.trim(), userId],
  );

  return rows[0] || null;
}

module.exports = {
  getUserById,
  updateUserProfile,
};
