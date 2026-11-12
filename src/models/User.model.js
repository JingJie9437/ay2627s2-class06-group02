const pool = require('./db');

// Columns that are safe to send back to the client (never the password hash)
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

// Login lookup – includes passwordHash, so NEVER send this result to the client
module.exports.findUserForLogin = async function findUserForLogin(field, value) {
  const column = field === 'email' ? '"email"' : '"phone"';
  const { rows } = await pool.query(
    `SELECT ${PUBLIC_COLUMNS}, "passwordHash" FROM "User" WHERE ${column} = $1`,
    [value],
  );
  return rows[0];
};

module.exports.findUserById = async function findUserById(id) {
  const { rows } = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM "User" WHERE "id" = $1`, [id]);
  return rows[0];
};
