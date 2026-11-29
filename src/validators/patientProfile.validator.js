'use strict';
const { getBookingWindow } = require('./appointmentWindow');

const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 100;
const SINGAPORE_MOBILE_PATTERN = /^[89]\d{7}$/;

function validatePatientProfile(input, now = Date.now()) {
  const errors = {};

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      valid: false,
      errors: {
        profile: 'A valid profile object is required.',
      },
    };
  }

  const allowedFields = ['fullName', 'phone', 'preferredLanguage', 'dateOfBirth'];
  const providedFields = Object.keys(input);

  for (const field of providedFields) {
    if (!allowedFields.includes(field)) {
      errors[field] = 'This field cannot be updated.';
    }
  }

  if (providedFields.length === 0) {
    errors.profile = 'At least one field must be provided.';
  }

  if (Object.hasOwn(input, 'fullName')) {
    if (typeof input.fullName !== 'string') {
      errors.fullName = 'Full name must be a string.';
    } else {
      const name = input.fullName.trim();

      if (name.length < NAME_MIN_LENGTH || name.length > NAME_MAX_LENGTH) {
        errors.fullName = 'Full name must contain between 2 and 100 characters.';
      }
    }
  }

  if (Object.hasOwn(input, 'phone')) {
    if (typeof input.phone !== 'string' || !SINGAPORE_MOBILE_PATTERN.test(input.phone.trim())) {
      errors.phone = 'Phone must be an 8-digit Singapore mobile number starting with 8 or 9.';
    }
  }

  if (
    Object.hasOwn(input, 'preferredLanguage') &&
    !['en', 'zh', 'ms', 'ta'].includes(input.preferredLanguage)
  ) {
    errors.preferredLanguage = 'Choose English, Chinese, Malay or Tamil.';
  }

  if (Object.hasOwn(input, 'dateOfBirth') && input.dateOfBirth !== null) {
    const value = input.dateOfBirth;
    const parsed = typeof value === 'string' ? new Date(`${value}T00:00:00Z`) : null;
    if (
      typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !parsed ||
      !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== value ||
      value < '1900-01-01' ||
      value > getBookingWindow(now).minDate
    ) {
      errors.dateOfBirth =
        'Enter a valid date of birth from 1900 to today (Singapore time), or leave it blank.';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

module.exports = {
  validatePatientProfile,
};
