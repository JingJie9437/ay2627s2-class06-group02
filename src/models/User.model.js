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

module.exports.findUserForLogin = async function findUserForLogin(field, value) {
  const column = field === 'email' ? '"email"' : '"phone"';
  const { rows } = await pool.query(
    `SELECT ${PUBLIC_COLUMNS}, "passwordHash", "lockedUntil"
     FROM "User" WHERE ${column} = $1`,
    [value],
  );
  return rows[0];
};

module.exports.findUserById = async function findUserById(id) {
  const { rows } = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM "User" WHERE "id" = $1`, [id]);
  return rows[0];
};

module.exports.recordFailedLogin = async function recordFailedLogin(id, maxAttempts, lockMinutes) {
  const { rows } = await pool.query(
    `UPDATE "User" SET
       "failedLoginCount" = CASE
         WHEN "lockedUntil" <= NOW() THEN 1
         ELSE "failedLoginCount" + 1
       END,
       "lockedUntil" = CASE
         WHEN "lockedUntil" <= NOW() THEN NULL
         WHEN "failedLoginCount" + 1 >= $2 THEN NOW() + make_interval(mins => $3)
         ELSE "lockedUntil"
       END
     WHERE "id" = $1
     RETURNING "failedLoginCount", "lockedUntil"`,
    [id, maxAttempts, lockMinutes],
  );
  return rows[0];
};

module.exports.resetFailedLogins = async function resetFailedLogins(id) {
  await pool.query(
    `UPDATE "User" SET "failedLoginCount" = 0, "lockedUntil" = NULL WHERE "id" = $1`,
    [id],
  );
};
