const jwt = require('jsonwebtoken');

// F12 – Blocks the request unless it carries a valid, unexpired JWT.
// On success, req.user = { id, role } for the route to use.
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
