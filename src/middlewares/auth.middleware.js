const jwt = require('jsonwebtoken');

// Reused from Ryan's feature/Signup-Login, commit 1ca9c0e.
// This is teammate authentication infrastructure, not Member 4's contribution.
module.exports.requireAuth = function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Please log in to continue.' });
  }
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.user = { id: Number(payload.sub), role: payload.role };
    return next();
  } catch (error) {
    const message =
      error.name === 'TokenExpiredError'
        ? 'Your session has expired. Please log in again.'
        : 'Please log in to continue.';
    return res.status(401).json({ error: message });
  }
};
