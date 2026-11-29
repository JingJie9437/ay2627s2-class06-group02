const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { validatePasswordChange } = require('../validators/changePassword.validator');
const {
  validateSignup,
  parseIdentifier,
  MAX_PASSWORD_BYTES,
} = require('../validators/signup.validator');

const {
  createUser,
  findUserForLogin,
  findUserById,
  findUserForPasswordChange,
  updatePasswordHash,
  recordFailedLogin,
  resetFailedLogins,
  listUsers,
} = require('../models/User.model');
const {
  requireAuth,
  requireRole,
  setSessionCookie,
  clearSessionCookie,
  isSupportedRole,
} = require('../middlewares/auth.middleware');

const router = express.Router();
const SALT_ROUNDS = 10;
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const INVALID_LOGIN = 'Invalid email/phone or password.';

const DUPLICATE_FIELDS = {
  users_email_key: { email: 'This email is already registered.' },
  users_phone_key: { phone: 'This phone number is already registered.' },
};

function startSession(res, user) {
  const token = jwt.sign({ sub: String(user.id), role: user.role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '1h',
  });
  setSessionCookie(res, token);
  return token;
}

function lockedResponse(res, lockedUntil) {
  const minutes = Math.max(1, Math.ceil((new Date(lockedUntil) - Date.now()) / 60000));
  return res.status(423).json({
    error: `Too many failed attempts. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
  });
}

router.post('/register', async (req, res, next) => {
  const { errors, data } = validateSignup(req.body);
  if (Object.keys(errors).length > 0) {
    return res.status(400).json({ errors });
  }

  try {
    const passwordHash = await bcrypt.hash(data.password, SALT_ROUNDS);
    const user = await createUser({ ...data, passwordHash });
    const token = startSession(res, user);
    return res.status(201).json({ message: 'Account created.', user, token });
  } catch (error) {
    if (error.code === '23505' && DUPLICATE_FIELDS[error.constraint]) {
      return res.status(409).json({ errors: DUPLICATE_FIELDS[error.constraint] });
    }
    return next(error);
  }
});

router.post('/login', async (req, res, next) => {
  const { identifier, password } = req.body || {};
  if (!identifier || typeof password !== 'string' || password.length === 0) {
    return res.status(400).json({ error: 'Enter your email/phone and password.' });
  }

  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return res.status(401).json({ error: INVALID_LOGIN });
  }

  try {
    const { field, value } = parseIdentifier(identifier);
    const user = await findUserForLogin(field, value);
    if (!user || !isSupportedRole(user.role)) {
      return res.status(401).json({ error: INVALID_LOGIN });
    }

    if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
      return lockedResponse(res, user.lockedUntil);
    }

    const passwordOk = await bcrypt.compare(password, user.passwordHash);
    if (!passwordOk) {
      const attempt = await recordFailedLogin(user.id, MAX_FAILED_LOGINS, LOCK_MINUTES);
      if (attempt.lockedUntil) {
        return lockedResponse(res, attempt.lockedUntil);
      }
      return res.status(401).json({ error: INVALID_LOGIN });
    }

    if (user.status !== 'ACTIVE') {
      return res.status(401).json({ error: INVALID_LOGIN });
    }

    await resetFailedLogins(user.id);

    const token = startSession(res, user);

    // eslint-disable-next-line no-unused-vars
    const { passwordHash, lockedUntil, ...safeUser } = user;
    return res.status(200).json({ token, user: safeUser });
  } catch (error) {
    return next(error);
  }
});

router.post('/logout', (req, res) => {
  clearSessionCookie(res);
  return res.status(200).json({ message: 'Logged out.' });
});

router.post('/change-password', requireAuth, async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const validation = validatePasswordChange(req.body);
  if (!validation.valid) return res.status(400).json({ errors: validation.errors });
  try {
    const user = await findUserForPasswordChange(req.user.id);
    if (!user || user.status !== 'ACTIVE') {
      return res.status(401).json({ error: 'Please log in to continue.' });
    }
    if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
      return lockedResponse(res, user.lockedUntil);
    }
    if (!(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) {
      const attempt = await recordFailedLogin(user.id, MAX_FAILED_LOGINS, LOCK_MINUTES);
      if (attempt.lockedUntil) return lockedResponse(res, attempt.lockedUntil);
      return res
        .status(400)
        .json({ errors: { currentPassword: 'Your current password is incorrect.' } });
    }
    if (await bcrypt.compare(req.body.newPassword, user.passwordHash)) {
      return res.status(400).json({
        errors: {
          newPassword: 'Your new password must be different from your current password.',
        },
      });
    }
    const hash = await bcrypt.hash(req.body.newPassword, SALT_ROUNDS);
    if (!(await updatePasswordHash(user.id, user.passwordHash, hash))) {
      return res
        .status(409)
        .json({ error: 'Your account changed during this request. Please try again.' });
    }
    return res.status(200).json({ message: 'Password changed successfully.' });
  } catch (error) {
    return next(error);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await findUserById(req.user.id);
    if (!user) {
      return res.status(401).json({ error: 'Please log in to continue.' });
    }
    return res.status(200).json(user);
  } catch (error) {
    return next(error);
  }
});

router.get('/users', requireAuth, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const users = await listUsers();
    return res.status(200).json(users);
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
