'use strict';

const { isValidPassword, MAX_PASSWORD_BYTES } = require('./signup.validator');

function validatePasswordChange(input) {
  const errors = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false, errors: { password: 'Enter your password change details.' } };
  }
  for (const field of Object.keys(input)) {
    if (!['currentPassword', 'newPassword', 'confirmPassword'].includes(field)) {
      errors[field] = 'This field is not allowed.';
    }
  }
  if (
    typeof input.currentPassword !== 'string' ||
    !input.currentPassword.length ||
    Buffer.byteLength(input.currentPassword, 'utf8') > MAX_PASSWORD_BYTES
  ) {
    errors.currentPassword = 'Enter your current password (at most 72 bytes).';
  }
  if (!isValidPassword(input.newPassword)) {
    errors.newPassword =
      'Password must be at least 8 characters with letters and numbers, and at most 72 bytes.';
  }
  if (
    typeof input.confirmPassword !== 'string' ||
    !input.confirmPassword.length ||
    input.confirmPassword !== input.newPassword
  ) {
    errors.confirmPassword = 'New passwords do not match.';
  }
  if (typeof input.newPassword === 'string' && input.newPassword === input.currentPassword) {
    errors.newPassword = 'Your new password must be different from your current password.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

module.exports = { validatePasswordChange };
