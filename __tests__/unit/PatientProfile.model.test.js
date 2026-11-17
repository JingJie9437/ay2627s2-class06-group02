'use strict';

jest.mock('../../src/models/db', () => ({
  query: jest.fn(),
  end: jest.fn(),
}));

const pool = require('../../src/models/db');

const {
  getPatientProfile,
  updatePatientProfile,
} = require('../../src/models/PatientProfile.model');

describe('PatientProfile.model', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getPatientProfile', () => {
    test('returns the authenticated patient profile', async () => {
      const patient = {
        userId: 7,
        fullName: 'Alex Tan',
        email: 'alex@example.com',
        phone: '91234567',
        role: 'PATIENT',
      };

      pool.query.mockResolvedValue({ rows: [patient] });

      const result = await getPatientProfile(7);

      expect(result).toEqual(patient);
      expect(pool.query).toHaveBeenCalledTimes(1);

      const [sql, params] = pool.query.mock.calls[0];

      expect(sql).toContain('FROM users');
      expect(sql).toContain('user_id = $1');
      expect(sql).toContain("role = 'PATIENT'");
      expect(sql).toContain("status = 'ACTIVE'");
      expect(params).toEqual([7]);
    });

    test('returns null when the patient does not exist', async () => {
      pool.query.mockResolvedValue({ rows: [] });

      await expect(getPatientProfile(999)).resolves.toBeNull();
    });

    test('propagates database errors', async () => {
      pool.query.mockRejectedValue(new Error('Database unavailable'));

      await expect(getPatientProfile(7)).rejects.toThrow('Database unavailable');
    });
  });

  describe('updatePatientProfile', () => {
    test('updates the full name', async () => {
      const updatedPatient = {
        userId: 7,
        fullName: 'Alexandra Tan',
        email: 'alex@example.com',
        phone: '91234567',
        role: 'PATIENT',
      };

      pool.query.mockResolvedValue({ rows: [updatedPatient] });

      const result = await updatePatientProfile(7, {
        fullName: '  Alexandra Tan  ',
      });

      expect(result).toEqual(updatedPatient);

      const [sql, params] = pool.query.mock.calls[0];

      expect(sql).toContain('UPDATE users');
      expect(sql).toContain('full_name = $1');
      expect(sql).toContain('user_id = $2');
      expect(params).toEqual(['Alexandra Tan', 7]);
    });

    test('updates the phone number', async () => {
      pool.query.mockResolvedValue({
        rows: [{ userId: 7, phone: '81234567' }],
      });

      await updatePatientProfile(7, {
        phone: ' 81234567 ',
      });

      const [sql, params] = pool.query.mock.calls[0];

      expect(sql).toContain('phone = $1');
      expect(params).toEqual(['81234567', 7]);
    });

    test('updates both permitted fields', async () => {
      pool.query.mockResolvedValue({
        rows: [{ userId: 7, fullName: 'Alex Tan', phone: '81234567' }],
      });

      await updatePatientProfile(7, {
        fullName: 'Alex Tan',
        phone: '81234567',
      });

      const [sql, params] = pool.query.mock.calls[0];

      expect(sql).toContain('full_name = $1');
      expect(sql).toContain('phone = $2');
      expect(sql).toContain('user_id = $3');
      expect(params).toEqual(['Alex Tan', '81234567', 7]);
    });

    test('does not update role, email or password', async () => {
      pool.query.mockResolvedValue({
        rows: [{ userId: 7, fullName: 'Alex Tan' }],
      });

      await updatePatientProfile(7, {
        fullName: 'Alex Tan',
        role: 'ADMIN',
        email: 'attacker@example.com',
        passwordHash: 'malicious',
      });

      const [sql, params] = pool.query.mock.calls[0];

      expect(sql).not.toMatch(/\bSET\s+role\s*=/i);
      expect(sql).not.toMatch(/\bemail\s*=/i);
      expect(sql).not.toMatch(/\bpassword_hash\s*=/i);
      expect(params).toEqual(['Alex Tan', 7]);
    });

    test('returns null without querying for empty updates', async () => {
      const result = await updatePatientProfile(7, {});

      expect(result).toBeNull();
      expect(pool.query).not.toHaveBeenCalled();
    });

    test('returns null when no active patient matches', async () => {
      pool.query.mockResolvedValue({ rows: [] });

      const result = await updatePatientProfile(999, {
        fullName: 'Alex Tan',
      });

      expect(result).toBeNull();
    });

    test('restricts updates to active patient accounts', async () => {
      pool.query.mockResolvedValue({ rows: [] });

      await updatePatientProfile(7, {
        fullName: 'Alex Tan',
      });

      const [sql] = pool.query.mock.calls[0];

      expect(sql).toContain("role = 'PATIENT'");
      expect(sql).toContain("status = 'ACTIVE'");
    });

    test('propagates database errors', async () => {
      pool.query.mockRejectedValue(new Error('Connection refused'));

      await expect(updatePatientProfile(7, { fullName: 'Alex Tan' })).rejects.toThrow(
        'Connection refused',
      );
    });
  });
});
