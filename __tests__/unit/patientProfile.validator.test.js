'use strict';

const { validatePatientProfile } = require('../../src/validators/patientProfile.validator');

test('birth dates use the Singapore day boundary and allow clearing an optional date', () => {
  const midnight = Date.parse('2026-11-28T16:00:00Z');
  expect(validatePatientProfile({ dateOfBirth: '2026-11-29' }, midnight).valid).toBe(true);
  expect(validatePatientProfile({ dateOfBirth: '2026-11-30' }, midnight).valid).toBe(false);
  expect(validatePatientProfile({ dateOfBirth: null }, midnight).valid).toBe(true);
});
test.each(['1899-12-31', '2026-02-30', '2026-13-01', '', 2002, [], {}])(
  'invalid birth date %p is rejected',
  (dateOfBirth) => {
    expect(validatePatientProfile({ dateOfBirth }).errors.dateOfBirth).toBeDefined();
  },
);

describe('Patient Profile Validation', () => {
  describe('Valid inputs', () => {
    test('accepts a valid full name', () => {
      expect(validatePatientProfile({ fullName: 'Alex Tan' })).toEqual({
        valid: true,
        errors: {},
      });
    });

    test('accepts a valid Singapore mobile number', () => {
      expect(validatePatientProfile({ phone: '91234567' }).valid).toBe(true);
    });

    test('accepts mobile numbers starting with 8', () => {
      expect(validatePatientProfile({ phone: '81234567' }).valid).toBe(true);
    });

    test('accepts both editable fields', () => {
      expect(
        validatePatientProfile({
          fullName: 'Alex Tan',
          phone: '91234567',
        }).valid,
      ).toBe(true);
    });

    test('rejects null phone because the database requires a phone number', () => {
      const result = validatePatientProfile({ phone: null });

      expect(result.valid).toBe(false);
      expect(result.errors.phone).toBeDefined();
    });
  });

  describe('Invalid full names', () => {
    test('rejects a name shorter than 2 characters', () => {
      expect(validatePatientProfile({ fullName: 'A' }).valid).toBe(false);
    });

    test('rejects an empty name', () => {
      expect(validatePatientProfile({ fullName: '' }).valid).toBe(false);
    });

    test('rejects whitespace-only names', () => {
      expect(validatePatientProfile({ fullName: '   ' }).valid).toBe(false);
    });

    test('rejects names longer than 100 characters', () => {
      expect(validatePatientProfile({ fullName: 'A'.repeat(101) }).valid).toBe(false);
    });

    test('rejects non-string names', () => {
      expect(validatePatientProfile({ fullName: 123 }).valid).toBe(false);
    });
  });

  describe('Invalid phone numbers', () => {
    test('rejects phone numbers with fewer than 8 digits', () => {
      expect(validatePatientProfile({ phone: '9123456' }).valid).toBe(false);
    });

    test('rejects phone numbers with more than 8 digits', () => {
      expect(validatePatientProfile({ phone: '912345678' }).valid).toBe(false);
    });

    test('rejects phone numbers starting with 1', () => {
      expect(validatePatientProfile({ phone: '12345678' }).valid).toBe(false);
    });

    test('rejects phone numbers containing letters', () => {
      expect(validatePatientProfile({ phone: '9123ABCD' }).valid).toBe(false);
    });

    test('rejects non-string phone numbers', () => {
      expect(validatePatientProfile({ phone: 91234567 }).valid).toBe(false);
    });
  });

  describe('Security and request validation', () => {
    test('rejects attempts to change role', () => {
      const result = validatePatientProfile({ role: 'ADMIN' });

      expect(result.valid).toBe(false);
      expect(result.errors.role).toBeDefined();
    });

    test('rejects attempts to change email', () => {
      const result = validatePatientProfile({
        email: 'attacker@example.com',
      });

      expect(result.valid).toBe(false);
      expect(result.errors.email).toBeDefined();
    });

    test('rejects attempts to change user ID', () => {
      expect(validatePatientProfile({ userId: 999 }).valid).toBe(false);
    });

    test('rejects empty update objects', () => {
      expect(validatePatientProfile({}).valid).toBe(false);
    });

    test('rejects null request bodies', () => {
      expect(validatePatientProfile(null).valid).toBe(false);
    });

    test('rejects array request bodies', () => {
      expect(validatePatientProfile([]).valid).toBe(false);
    });
  });
});
