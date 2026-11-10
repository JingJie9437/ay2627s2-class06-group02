const pool = require('./db');

const PUBLIC_COLUMNS = '"id", "fullName", "email", "phone", "role", "status", "createdAt"';

module.exports.createUser = async function createUser(user) {
  const { rows } = await pool.query(
    `INSERT INTO "User"
       ("fullName", "email", "phone", "dateOfBirth", "preferredLanguage", "passwordHash")
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${PUBLIC_COLUMNS}`,
    [
      user.fullName,
      user.email,
      user.phone,
      user.dateOfBirth,
      user.preferredLanguage,
      user.passwordHash,
    ],
  );
  return rows[0];
};
