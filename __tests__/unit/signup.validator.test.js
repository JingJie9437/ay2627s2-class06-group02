const {
  validateSignup,
  normalisePhone,
  parseIdentifier,
} = require('../../src/validators/signup.validator');

const validBody = {
  fullName: 'Tan Ah Kow',
  email: ' Tan@Example.com ',
  phone: '+65 9123 4567',
  dateOfBirth: '2000-02-29',
  preferredLanguage: 'en',
  password: 'abc12345',
  confirmPassword: 'abc12345',
  agreeTerms: true,
};

describe('validateSignup', () => {
  test('accepts a valid body and cleans email and phone', () => {
    const { errors, data } = validateSignup(validBody);
    expect(errors).toEqual({});
    expect(data.email).toBe('tan@example.com');
    expect(data.phone).toBe('91234567');
  });

  test('rejects an empty body with an error for every required field', () => {
    const { errors } = validateSignup({});
    expect(Object.keys(errors).sort()).toEqual(
      ['agreeTerms', 'email', 'fullName', 'password', 'phone'].sort(),
    );
  });

  test.each([
    ['phone', '61234567'],
    ['phone', '9123456'],
    ['email', 'not-an-email'],
    ['fullName', 'A'],
    ['password', 'abcdefgh'],
    ['password', '12345678'],
    ['dateOfBirth', '2023-02-31'],
    ['dateOfBirth', '2999-01-01'],
    ['preferredLanguage', 'fr'],
  ])('rejects invalid %s: %s', (field, value) => {
    const body = { ...validBody, [field]: value };
    if (field === 'password') body.confirmPassword = value;
    expect(validateSignup(body).errors[field]).toBeDefined();
  });

  test('rejects a multibyte password over 72 bytes even when under 72 characters', () => {
    const password = 'é'.repeat(36) + 'A1';
    const { errors } = validateSignup({ ...validBody, password, confirmPassword: password });
    expect(password.length).toBe(38);
    expect(errors.password).toBeDefined();
  });

  test('accepts a password of exactly 72 bytes', () => {
    const password = 'é'.repeat(35) + 'A1';
    const { errors } = validateSignup({ ...validBody, password, confirmPassword: password });
    expect(Buffer.byteLength(password)).toBe(72);
    expect(errors.password).toBeUndefined();
  });

  test('rejects mismatched passwords', () => {
    const { errors } = validateSignup({ ...validBody, confirmPassword: 'different1' });
    expect(errors.confirmPassword).toBe('Passwords do not match.');
  });

  test.each([
    ['0001-01-01', 'Date of birth must be in 1900 or later.'],
    ['2999-01-01', 'Date of birth cannot be in the future.'],
    ['2023-02-31', 'Enter a valid date of birth.'],
  ])('gives a specific message for date of birth %s', (dateOfBirth, message) => {
    expect(validateSignup({ ...validBody, dateOfBirth }).errors.dateOfBirth).toBe(message);
  });

  test('allows date of birth to be left out', () => {
    const { errors, data } = validateSignup({ ...validBody, dateOfBirth: '' });
    expect(errors.dateOfBirth).toBeUndefined();
    expect(data.dateOfBirth).toBeNull();
  });
});

describe('normalisePhone', () => {
  test.each([
    ['9123 4567', '91234567'],
    ['+65 9123 4567', '91234567'],
    ['6591234567', '91234567'],
    ['9123-4567', '91234567'],
  ])('%s -> %s', (input, expected) => {
    expect(normalisePhone(input)).toBe(expected);
  });
});

describe('parseIdentifier', () => {
  test('treats input with @ as a lowercase email', () => {
    expect(parseIdentifier('  Tan@Example.com ')).toEqual({
      field: 'email',
      value: 'tan@example.com',
    });
  });

  test('treats other input as a phone number', () => {
    expect(parseIdentifier('+65 9123 4567')).toEqual({ field: 'phone', value: '91234567' });
  });

  test('handles non-string input', () => {
    expect(parseIdentifier(undefined)).toEqual({ field: 'phone', value: '' });
  });
});

test('signup uses the local calendar day at midnight for birth dates', () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-01T00:30:00+08:00'));
  try {
    expect(
      validateSignup({ ...validBody, dateOfBirth: '2026-12-01' }).errors.dateOfBirth,
    ).toBeUndefined();
    expect(validateSignup({ ...validBody, dateOfBirth: '2026-12-02' }).errors.dateOfBirth).toBe(
      'Date of birth cannot be in the future.',
    );
  } finally {
    jest.useRealTimers();
  }
});
