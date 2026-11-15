const pool = require('./db');

// Columns that are safe to send back to the client (never the password hash)
// Ryan's API keeps its camelCase response, using Saf's existing booking IDs.
const PUBLIC_COLUMNS =
  'user_id AS id, full_name AS "fullName", email, phone, role, status, created_at AS "createdAt"';

module.exports.createUser = async function createUser(user) {
  const { rows } = await pool.query(
    `INSERT INTO users
       (full_name, email, phone, date_of_birth, preferred_language, password_hash)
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
    `SELECT ${PUBLIC_COLUMNS}, password_hash AS "passwordHash" FROM users
     WHERE ${field === 'email' ? 'LOWER(email)' : column} = $1`,
    [value],
  );
  return rows[0];
};

module.exports.findUserById = async function findUserById(id) {
  const { rows } = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE user_id = $1`, [id]);
  return rows[0];
};
