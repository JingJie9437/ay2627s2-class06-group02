const { test, expect } = require('@playwright/test');
const { PASSWORD } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');
const { pool, createFixture, removeFixture } = createBrowserDbFixtures();
let fixture;
test.beforeEach(async () => {
  fixture = await createFixture();
});
test.afterEach(async () => {
  await removeFixture(fixture);
});
test.afterAll(() => pool.end());
async function login(page, index = 0) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[index].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(index === 2 ? /\/dashboard\.html$/ : /patient-dashboard\.html$/);
}
test('patient can cancel account deletion, then confirm deletion and cannot sign in again', async ({
  page,
}) => {
  await login(page);
  await page.goto('/profile.html');
  await page.getByRole('button', { name: 'Delete My Account', exact: true }).click();
  await page.getByLabel('Current Password for account deletion', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Keep My Account', exact: true }).click();
  await page.getByRole('button', { name: 'Delete My Account', exact: true }).click();
  await expect(
    page.getByLabel('Current Password for account deletion', { exact: true }),
  ).toHaveValue('');
  await page.getByLabel('Current Password for account deletion', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Type DELETE to confirm', { exact: true }).fill('delete');
  await page.getByRole('button', { name: 'Permanently Delete Account', exact: true }).click();
  await expect(page.locator('#deleteAccountStatus')).toContainText('exactly');
  await page.getByLabel('Type DELETE to confirm', { exact: true }).fill('DELETE');
  await page.getByRole('button', { name: 'Permanently Delete Account', exact: true }).click();
  await expect(page).toHaveURL(/login\.html\?accountDeleted=1$/);
  await expect(page.locator('#formMessage')).toHaveText('Your account has been deleted.');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[0].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page.locator('#formMessage')).toContainText('Invalid');
});
