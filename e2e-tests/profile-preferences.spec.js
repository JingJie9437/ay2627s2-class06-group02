const { test, expect } = require('@playwright/test');
const {
  pool,
  PASSWORD,
  createFixture,
  removeFixture,
} = require('../__tests__/helpers/qnext.fixtures');
let fixture;
test.beforeAll(async () => {
  fixture = await createFixture();
});
test.afterAll(async () => {
  await removeFixture(fixture);
  await pool.end();
});
async function openProfile(page) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[0].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/patient-dashboard\.html$/);
  await page.goto('/profile.html');
  await expect(page.getByRole('button', { name: 'Edit Profile', exact: true })).toBeEnabled();
}
test('language is editable, survives reload and cancellation restores the saved preference', async ({
  page,
}) => {
  await openProfile(page);
  const language = page.getByLabel('Preferred Language', { exact: true });
  await expect(language).toBeDisabled();
  await page.getByRole('button', { name: 'Edit Profile', exact: true }).click();
  await language.selectOption('ms');
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await expect(page.locator('#status')).toHaveText('Profile updated successfully.');
  await page.reload();
  await expect(language).toHaveValue('ms');
  await page.getByRole('button', { name: 'Edit Profile', exact: true }).click();
  await language.selectOption('ta');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(language).toHaveValue('ms');
  expect(
    (
      await pool.query('SELECT preferred_language FROM users WHERE user_id=$1', [
        fixture.users[0].id,
      ])
    ).rows[0].preferred_language,
  ).toBe('ms');
});
