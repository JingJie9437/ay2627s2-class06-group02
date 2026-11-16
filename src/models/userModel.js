const pool = require('./db');

// Retrieve a patient's profile by user ID
async function getUserById(userId) {
  const { rows } = await pool.query(
    `SELECT "id", "fullName", "email", "phone", "role"
     FROM "User"
     WHERE "id" = $1 AND "role" = 'PATIENT'`,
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
    `UPDATE "User"
     SET "fullName" = $1, "phone" = $2
     WHERE "id" = $3 AND "role" = 'PATIENT'
     RETURNING "id", "fullName", "email", "phone", "role"`,
    [fullName.trim(), phone.trim(), userId],
  );

  return rows[0] || null;
}

module.exports = {
  getUserById,
  updateUserProfile,
};
