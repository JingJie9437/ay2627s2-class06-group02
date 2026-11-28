const NAME_REGEX = /^\p{L}[\p{L} .,'/-]{1,99}$/u;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SG_MOBILE_REGEX = /^[89]\d{7}$/;
const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
const MAX_PASSWORD_BYTES = 72;
const LANGUAGES = ['en', 'zh', 'ms', 'ta'];

function normalisePhone(phone) {
  let digits = String(phone).replace(/[\s-]/g, '');
  if (digits.startsWith('+65')) digits = digits.slice(3);
  else if (digits.length === 10 && digits.startsWith('65')) digits = digits.slice(2);
  return digits;
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return false;
  if (date.toISOString().slice(0, 10) !== value) return false;
  return date <= new Date() && date.getUTCFullYear() >= 1900;
}
function isValidPassword(password) {
  return (
    typeof password === 'string' &&
    PASSWORD_REGEX.test(password) &&
    Buffer.byteLength(password, 'utf8') <= MAX_PASSWORD_BYTES
  );
}

function validateSignup(body = {}) {
  const errors = {};
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = body.phone ? normalisePhone(body.phone) : '';
  const dateOfBirth = body.dateOfBirth || null;
  const preferredLanguage = body.preferredLanguage || 'en';
  const { password, confirmPassword, agreeTerms } = body;

  if (!NAME_REGEX.test(fullName)) {
    errors.fullName = 'Enter your full name (2–100 letters).';
  }
  if (!EMAIL_REGEX.test(email) || email.length > 254) {
    errors.email = 'Enter a valid email address.';
  }
  if (!SG_MOBILE_REGEX.test(phone)) {
    errors.phone = 'Enter a valid Singapore mobile number (8 digits starting with 8 or 9).';
  }
  if (dateOfBirth !== null && !isValidDate(dateOfBirth)) {
    errors.dateOfBirth = 'Enter a valid date of birth that is not in the future.';
  }
  if (!LANGUAGES.includes(preferredLanguage)) {
    errors.preferredLanguage = 'Choose a supported language.';
  }
  if (!isValidPassword(password)) {
    errors.password =
      'Password must be at least 8 characters with letters and numbers, and at most 72 bytes.';
  }
  if (password !== confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  if (agreeTerms !== true) {
    errors.agreeTerms = 'You must agree to the Terms of Service and Privacy Policy.';
  }

  return {
    errors,
    data: { fullName, email, phone, dateOfBirth, preferredLanguage, password },
  };
}

// F12 – Works out whether the login box holds an email or a phone number
function parseIdentifier(identifier) {
  const value = typeof identifier === 'string' ? identifier.trim() : '';
  if (value.includes('@')) {
    return { field: 'email', value: value.toLowerCase() };
  }
  return { field: 'phone', value: normalisePhone(value) };
}

module.exports = {
  validateSignup,
  normalisePhone,
  parseIdentifier,
  isValidPassword,
  MAX_PASSWORD_BYTES,
};
