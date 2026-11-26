const { findUserById } = require('../models/User.model');

// Member 5 owns login/JWTs. Operations additionally check the current account,
// so an old token cannot retain access after a role change or suspension.
module.exports = async function requireAdmin(req, res, next) {
  if (!Number.isSafeInteger(req.user.id) || req.user.id < 1 || req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Admin access is required.' });
  }
  try {
    const account = await findUserById(req.user.id);
    if (account?.role !== 'ADMIN' || account?.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Admin access is required.' });
    }
    return next();
  } catch (error) {
    return next(error);
  }
};
