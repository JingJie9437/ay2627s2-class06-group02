const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { validateSignup, parseIdentifier } = require('../validators/signup.validator');
const { createUser, findUserForLogin, findUserById } = require('../models/User.model');
const { requireAuth } = require('../middlewares/auth.middleware');

const router = express.Router();
const SALT_ROUNDS = 10;

// Maps a unique-index name in schema.sql to the form field it belongs to
const DUPLICATE_FIELDS = {
  users_email_key: { email: 'This email is already registered.' },
  users_email_lower_key: { email: 'This email is already registered.' },
  users_phone_key: { phone: 'This phone number is already registered.' },
};

// F12 – Patient sign-up
router.post('/signup', async (req, res, next) => {
  const { errors, data } = validateSignup(req.body);
  if (Object.keys(errors).length > 0) {
    return res.status(400).json({ errors });
  }

  try {
    const passwordHash = await bcrypt.hash(data.password, SALT_ROUNDS);
    const user = await createUser({ ...data, passwordHash });
    return res.status(201).json({ message: 'Account created. Please log in.', user });
  } catch (error) {
    // 23505 = PostgreSQL unique_violation (email or phone already taken)
    if (error.code === '23505' && DUPLICATE_FIELDS[error.constraint]) {
      return res.status(409).json({ errors: DUPLICATE_FIELDS[error.constraint] });
    }
    return next(error);
  }
});

// Same message for every failure, so attackers can't tell which accounts exist
const INVALID_LOGIN = 'Invalid email/phone or password.';

// F12 – Login with email OR phone + password, returns a JWT
router.post('/login', async (req, res, next) => {
  const { identifier, password } = req.body || {};
  if (!identifier || typeof password !== 'string' || password.length === 0) {
    return res.status(400).json({ error: 'Enter your email/phone and password.' });
  }

  try {
    const { field, value } = parseIdentifier(identifier);
    const user = await findUserForLogin(field, value);
    const passwordOk = user ? await bcrypt.compare(password, user.passwordHash) : false;

    if (!passwordOk || user.status !== 'ACTIVE') {
      return res.status(401).json({ error: INVALID_LOGIN });
    }

    const token = jwt.sign({ sub: String(user.id), role: user.role }, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '1h',
    });

    // Strip the hash before anything leaves the server
    const { passwordHash, ...safeUser } = user; // eslint-disable-line no-unused-vars
    return res.status(200).json({ token, user: safeUser });
  } catch (error) {
    return next(error);
  }
});

// F12 – Returns the logged-in user (proves the JWT works)
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await findUserById(req.user.id);
    if (!user || user.status !== 'ACTIVE') {
      return res.status(401).json({ error: 'Please log in to continue.' });
    }
    return res.status(200).json(user);
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
