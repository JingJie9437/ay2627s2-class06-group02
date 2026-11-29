const jwt = require('jsonwebtoken');
const { findUserById } = require('../models/User.model');

const SESSION_COOKIE = 'qnext_session';

function isSupportedRole(role) {
  return role === 'PATIENT' || role === 'ADMIN';
}

module.exports.isSupportedRole = isSupportedRole;

function readSessionCookie(req) {
  const cookies = (req.headers.cookie || '').split(';');
  for (const cookie of cookies) {
    const [name, ...rest] = cookie.trim().split('=');
    if (name === SESSION_COOKIE) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

function readToken(req) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme === 'Bearer' && token) {
    return token;
  }
  return readSessionCookie(req);
}

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
});

module.exports.setSessionCookie = function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, cookieOptions());
};

module.exports.clearSessionCookie = function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
};

function createAuthenticationMiddleware(unauthorized) {
  return async function authenticate(req, res, next) {
    let payload;
    try {
      const token = readToken(req);
      if (!token) {
        return unauthorized(req, res, 'Please log in to continue.');
      }
      payload = jwt.verify(token, process.env.JWT_SECRET);
      if (!Number.isSafeInteger(Number(payload.sub)) || Number(payload.sub) <= 0) {
        return unauthorized(req, res, 'Please log in to continue.');
      }
    } catch (error) {
      const message =
        error.name === 'TokenExpiredError'
          ? 'Your session has expired. Please log in again.'
          : 'Please log in to continue.';
      return unauthorized(req, res, message);
    }

    try {
      // A signed token must still belong to a current, active account.
      const user = await findUserById(Number(payload.sub));
      if (
        !user ||
        user.status !== 'ACTIVE' ||
        !isSupportedRole(user.role) ||
        user.role !== payload.role
      ) {
        return unauthorized(req, res, 'Please log in to continue.');
      }
      req.user = { id: user.id, role: user.role };
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports.requireAuth = createAuthenticationMiddleware((req, res, message) =>
  res.status(401).json({ error: message }),
);

module.exports.requirePageRole = function requirePageRole(...allowedRoles) {
  return [
    (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      next();
    },
    createAuthenticationMiddleware((req, res) => res.redirect('/login.html?expired=1')),
    (req, res, next) => {
      if (!allowedRoles.includes(req.user.role)) {
        return res.redirect('/patient-dashboard.html');
      }
      return next();
    },
  ];
};

module.exports.requireRole = function requireRole(...allowedRoles) {
  return function checkRole(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Please log in to continue.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to access this.' });
    }
    return next();
  };
};
