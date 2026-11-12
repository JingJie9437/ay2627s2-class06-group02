
const pool = require('./db');

// Retrieve a patient's profile by user ID
async function getUserById(userId) {
  const { rows } = await pool.query(
    `SELECT user_id, full_name, email, phone, role
     FROM users
     WHERE user_id = $1`,
    [userId]
  );

  return rows[0] || null;
}

// Update a patient's name and phone number
async function updateUserProfile(userId, fullName, phone) {
  const { rows } = await pool.query(
    `UPDATE users
     SET full_name = $1, phone = $2
     WHERE user_id = $3 AND role = 'PATIENT'
     RETURNING user_id, full_name, email, phone, role`,
    [fullName, phone, userId]
  );

  return rows[0] || null;
}

module.exports = {
  getUserById,
  updateUserProfile
};
