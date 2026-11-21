const pool = require('./db');

const PUBLIC_COLUMNS = `user_id AS "id", full_name AS "fullName", email, phone,
  TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS "dateOfBirth",
  preferred_language AS "preferredLanguage", role, status, created_at AS "createdAt"`;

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

module.exports.findUserForLogin = async function findUserForLogin(field, value) {
  const column = field === 'email' ? 'email' : 'phone';
  const { rows } = await pool.query(
    `SELECT ${PUBLIC_COLUMNS}, password_hash AS "passwordHash", locked_until AS "lockedUntil"
     FROM users WHERE ${column} = $1`,
    [value],
  );
  return rows[0];
};

module.exports.findUserById = async function findUserById(id) {
  const { rows } = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE user_id = $1`, [id]);
  return rows[0];
};

module.exports.recordFailedLogin = async function recordFailedLogin(id, maxAttempts, lockMinutes) {
  const { rows } = await pool.query(
    `UPDATE users SET
       failed_login_count = CASE
         WHEN locked_until <= NOW() THEN 1
         ELSE failed_login_count + 1
       END,
       locked_until = CASE
         WHEN locked_until <= NOW() THEN NULL
         WHEN failed_login_count + 1 >= $2 THEN NOW() + make_interval(mins => $3)
         ELSE locked_until
       END
     WHERE user_id = $1
     RETURNING failed_login_count AS "failedLoginCount", locked_until AS "lockedUntil"`,
    [id, maxAttempts, lockMinutes],
  );
  return rows[0];
};

module.exports.resetFailedLogins = async function resetFailedLogins(id) {
  await pool.query(
    'UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE user_id = $1',
    [id],
  );
};

module.exports.listUsers = async function listUsers() {
  const { rows } = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM users ORDER BY user_id`);
  return rows;
};
