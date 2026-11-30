const { test, expect } = require('@playwright/test');
const { PASSWORD } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');
const { pool, createFixture, closeFixture } = createBrowserDbFixtures();
const { createPhotoPng } = require('../__tests__/helpers/profilePhoto.fixture');
let fixture;
test.beforeAll(async () => {
  fixture = await createFixture();
});
test.afterAll(async () => {
  await closeFixture(fixture);
});
test.beforeEach(async ({ page }) => {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[0].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/patient-dashboard\.html$/);
  await page.goto('/profile.html');
  await expect(page.getByRole('button', { name: 'Edit Profile', exact: true })).toBeEnabled();
});
test('discard confirmation preserves edits when dismissed and restores values when accepted', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Edit Profile', exact: true }).click();
  const name = page.getByLabel('Full Name', { exact: true });
  await name.fill('Draft Name');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(name).toHaveValue('Draft Name');
  await expect(name).toBeEnabled();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(name).toHaveValue('Day Five Patient');
  await expect(name).toBeDisabled();
});
test('sidebar navigation is guarded without saving or prompting twice', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit Profile', exact: true }).click();
  await page.getByLabel('Full Name', { exact: true }).fill('Draft Name');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page
    .getByRole('navigation')
    .getByRole('link', { name: 'Book Appointment', exact: true })
    .click();
  await expect(page).toHaveURL(/profile\.html$/);
  let prompts = 0;
  page.on('dialog', async (dialog) => {
    prompts++;
    await dialog.accept();
  });
  await page
    .getByRole('navigation')
    .getByRole('link', { name: 'Book Appointment', exact: true })
    .click();
  await expect(page).toHaveURL(/booking\.html$/);
  expect(prompts).toBe(1);
  expect(
    (await pool.query('SELECT full_name FROM users WHERE user_id=$1', [fixture.users[0].id]))
      .rows[0].full_name,
  ).toBe('Day Five Patient');
});
test('an unsaved photo preview also guards logout and reload', async ({ page }) => {
  await page
    .locator('#photoFile')
    .setInputFiles({ name: 'preview.png', mimeType: 'image/png', buffer: createPhotoPng() });
  await expect(page.locator('#photoStatus')).toContainText('Preview ready.');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await expect(page).toHaveURL(/profile\.html$/);
  expect(
    await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(true);
  await page.getByRole('button', { name: 'Cancel Photo', exact: true }).click();
  expect(
    await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(false);
});
test('saving freezes editable fields and a failed save retains the draft', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit Profile', exact: true }).click();
  const name = page.getByLabel('Full Name', { exact: true });
  await name.fill('Draft Name');
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/api/patients/me', async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    await gate;
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Temporarily unavailable.' }),
    });
  });
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await expect(name).toBeDisabled();
  release();
  await expect(page.locator('#status')).toHaveText('Unable to save profile.');
  await expect(name).toBeEnabled();
  await expect(name).toHaveValue('Draft Name');
});
