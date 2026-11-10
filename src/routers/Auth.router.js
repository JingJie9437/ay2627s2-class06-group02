const express = require('express');
const bcrypt = require('bcryptjs');
const { validateSignup } = require('../validators/signup.validator');
const { createUser } = require('../models/User.model');

const router = express.Router();
const SALT_ROUNDS = 10;

const DUPLICATE_FIELDS = {
  User_email_key: { email: 'This email is already registered.' },
  User_phone_key: { phone: 'This phone number is already registered.' },
};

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
    if (error.code === '23505' && DUPLICATE_FIELDS[error.constraint]) {
      return res.status(409).json({ errors: DUPLICATE_FIELDS[error.constraint] });
    }
    return next(error);
  }
});

module.exports = router;
