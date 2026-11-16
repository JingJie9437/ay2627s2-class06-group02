
jest.mock('../../src/models/db', () => ({
  query: jest.fn()
}));

const pool = require('../../src/models/db');
const { updateUserProfile } = require('../../src/models/userModel');

describe('Patient Profile Validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('rejects an empty full name', async () => {
    await expect(
      updateUserProfile(1, '   ', '91234567')
    ).rejects.toThrow('Invalid full name');

    expect(pool.query).not.toHaveBeenCalled();
  });

  test('rejects a full name exceeding 100 characters', async () => {
    await expect(
      updateUserProfile(1, 'A'.repeat(101), '91234567')
    ).rejects.toThrow('Invalid full name');

    expect(pool.query).not.toHaveBeenCalled();
  });

  test('rejects an invalid Singapore mobile number', async () => {
    await expect(
      updateUserProfile(1, 'Alex Tan', '12345678')
    ).rejects.toThrow('Invalid Singapore mobile number');

    expect(pool.query).not.toHaveBeenCalled();
  });

  test('accepts valid patient profile information', async () => {
    const mockUser = {
      user_id: 1,
      full_name: 'Alex Tan',
      email: 'alex@example.com',
      phone: '91234567',
      role: 'PATIENT'
    };

    pool.query.mockResolvedValueOnce({
      rows: [mockUser]
    });

    const result = await updateUserProfile(
      1,
      'Alex Tan',
      '91234567'
    );

    expect(result).toEqual(mockUser);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });
});
