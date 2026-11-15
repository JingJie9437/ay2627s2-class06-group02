const pool = require('../models/db');

// Member 5 owns login/JWTs. Operations additionally check the current account,
// so an old token cannot retain access after a role change or suspension.
module.exports = async function requireAdmin(req, res, next) {
  if (!Number.isSafeInteger(req.user.id) || req.user.id < 1 || req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Admin access is required.' });
  }
  try {
    const { rows } = await pool.query('SELECT role, status FROM users WHERE user_id = $1', [
      req.user.id,
    ]);
    if (rows[0]?.role !== 'ADMIN' || rows[0]?.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Admin access is required.' });
    }
    return next();
  } catch (error) {
    return next(error);
  }
};
