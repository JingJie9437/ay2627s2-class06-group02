const { validatePasswordChange } = require('../../src/validators/changePassword.validator');

const valid = () => ({
  currentPassword: 'Original123!',
  newPassword: 'Replacement456!',
  confirmPassword: 'Replacement456!',
});

test('accepts the same password requirements as signup', () => {
  expect(validatePasswordChange(valid())).toEqual({ valid: true, errors: {} });
});

test.each([null, [], 'password', undefined])('rejects malformed request bodies: %p', (input) => {
  expect(validatePasswordChange(input).valid).toBe(false);
});

test.each(['short1', 'lettersonly', '123456789', 'Password1\n', `A1${'é'.repeat(36)}`])(
  'rejects a new password that violates policy',
  (newPassword) => {
    expect(
      validatePasswordChange({ ...valid(), newPassword, confirmPassword: newPassword }).errors
        .newPassword,
    ).toBeDefined();
  },
);

test('counts the bcrypt limit in UTF-8 bytes and accepts its exact boundary', () => {
  const password = `A1${'é'.repeat(35)}`;
  expect(Buffer.byteLength(password)).toBe(72);
  expect(
    validatePasswordChange({ ...valid(), newPassword: password, confirmPassword: password }).valid,
  ).toBe(true);
});

test('requires the current password and rejects password reuse', () => {
  expect(
    validatePasswordChange({ ...valid(), currentPassword: '' }).errors.currentPassword,
  ).toBeDefined();
  expect(
    validatePasswordChange({
      ...valid(),
      newPassword: 'Original123!',
      confirmPassword: 'Original123!',
    }).errors.newPassword,
  ).toBeDefined();
});

test('requires a matching confirmation', () => {
  expect(
    validatePasswordChange({ ...valid(), confirmPassword: '' }).errors.confirmPassword,
  ).toBeDefined();
  expect(
    validatePasswordChange({ ...valid(), confirmPassword: 'Another789!' }).errors.confirmPassword,
  ).toBeDefined();
});

test('refuses identity and role fields instead of accepting a target account', () => {
  const result = validatePasswordChange({ ...valid(), userId: 12, role: 'ADMIN' });
  expect(result.errors.userId).toBeDefined();
  expect(result.errors.role).toBeDefined();
});
