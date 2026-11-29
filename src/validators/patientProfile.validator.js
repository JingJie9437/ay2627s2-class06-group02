'use strict';

const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 100;
const SINGAPORE_MOBILE_PATTERN = /^[89]\d{7}$/;

function validatePatientProfile(input) {
  const errors = {};

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      valid: false,
      errors: {
        profile: 'A valid profile object is required.',
      },
    };
  }

  const allowedFields = ['fullName', 'phone', 'preferredLanguage'];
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

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

module.exports = {
  validatePatientProfile,
};
