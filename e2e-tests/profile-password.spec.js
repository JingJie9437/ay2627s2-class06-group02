const { test, expect } = require('@playwright/test');
const bcrypt = require('bcryptjs');
const { PASSWORD } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');

const { pool, createFixture, closeFixture } = createBrowserDbFixtures();

let fixture;
let originalHash;
const NEW_PASSWORD = 'UpdatedProfile456!';
test.beforeAll(async () => {
  fixture = await createFixture();
  originalHash = await bcrypt.hash(PASSWORD, 4);
});
test.beforeEach(async () => {
  await pool.query(
    'UPDATE users SET password_hash=$1,failed_login_count=0,locked_until=NULL WHERE user_id=$2',
    [originalHash, fixture.users[0].id],
  );
});
test.afterAll(() => closeFixture(fixture));

async function login(page, password = PASSWORD) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[0].email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/patient-dashboard\.html$/);
}
async function openForm(page) {
  await login(page);
  await page.goto('/profile.html');
  await page.getByRole('button', { name: 'Change Password', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
}
async function fillPasswords(page, current = PASSWORD, next = NEW_PASSWORD, confirm = next) {
  await page.getByLabel('Current Password', { exact: true }).fill(current);
  await page.getByLabel('New Password', { exact: true }).fill(next);
  await page.getByLabel('Confirm New Password', { exact: true }).fill(confirm);
}

test('profile shows only a button; cancelling or closing clears every masked field', async ({
  page,
}) => {
  await login(page);
  await page.goto('/profile.html');
  await expect(page.getByRole('button', { name: 'Change Password', exact: true })).toBeEnabled();
  await expect(page.locator('input[type="password"]:visible')).toHaveCount(0);
  expect(JSON.stringify(await (await page.request.get('/api/patients/me')).json())).not.toMatch(
    /password|hash/i,
  );
  await page.getByRole('button', { name: 'Change Password', exact: true }).click();
  for (const id of ['currentPassword', 'newPassword', 'confirmPassword']) {
    await expect(page.locator(`#${id}`)).toHaveAttribute('type', 'password');
    await expect(page.locator(`#${id}`)).toHaveValue('');
  }
  await fillPasswords(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('button', { name: 'Change Password', exact: true }).click();
  for (const id of ['currentPassword', 'newPassword', 'confirmPassword'])
    await expect(page.locator(`#${id}`)).toHaveValue('');
  await fillPasswords(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('input[type="password"]:visible')).toHaveCount(0);
  await expect(page.locator('#newPassword')).toHaveValue('');
});

test('requires a strong, different new password and matching confirmation before submitting', async ({
  page,
}) => {
  let submissions = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/api/auth/change-password')) submissions++;
  });
  await openForm(page);
  await fillPasswords(page, PASSWORD, 'weak', 'weak');
  await page.getByRole('button', { name: 'Save Password', exact: true }).click();
  await expect(page.locator('#newPasswordError')).toContainText('at least 8 characters');
  await fillPasswords(page, PASSWORD, PASSWORD, PASSWORD);
  await page.getByRole('button', { name: 'Save Password', exact: true }).click();
  await expect(page.locator('#newPasswordError')).toContainText('different');
  await fillPasswords(page, PASSWORD, NEW_PASSWORD, 'Mismatch789!');
  await page.getByRole('button', { name: 'Save Password', exact: true }).click();
  await expect(page.locator('#confirmPasswordError')).toContainText('do not match');
  expect(submissions).toBe(0);
});

test('changes the stored password and logs in with the new value without displaying it on the profile', async ({
  page,
}, testInfo) => {
  await openForm(page);
  await fillPasswords(page, 'Incorrect123!');
  await page.getByRole('button', { name: 'Save Password', exact: true }).click();
  await expect(page.locator('#currentPasswordError')).toContainText('incorrect');
  await fillPasswords(page);
  await page.screenshot({
    path: testInfo.outputPath('change-password-dialog.png'),
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Save Password', exact: true }).click();
  await expect(page.locator('#passwordChangeNotice')).toHaveText('Password changed successfully.');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  for (const id of ['currentPassword', 'newPassword', 'confirmPassword'])
    await expect(page.locator(`#${id}`)).toHaveValue('');
  await expect(page.locator('body')).not.toContainText(NEW_PASSWORD);
  await page.goto('/patient-dashboard.html');
  await page.getByRole('button', { name: 'Log Out', exact: true }).click();
  await expect(page).toHaveURL(/login\.html/);
  await page.getByLabel('Email or Phone Number').fill(fixture.users[0].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page.locator('#formMessage')).toContainText('Invalid');
  await page.getByLabel('Password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/patient-dashboard\.html$/);
});
