const { test, expect } = require('@playwright/test');
const { PASSWORD } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');
const { createPhotoPng } = require('../__tests__/helpers/profilePhoto.fixture');

const { pool, createFixture, closeFixture } = createBrowserDbFixtures();

let fixture;
test.beforeAll(async () => {
  fixture = await createFixture();
});
test.beforeEach(async () => {
  await pool.query('DELETE FROM patient_profile_photos WHERE user_id=$1', [fixture.users[0].id]);
});
test.afterAll(() => closeFixture(fixture));
async function openProfile(page) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[0].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/patient-dashboard\.html$/);
  await page.goto('/profile.html');
  await expect(page.getByRole('button', { name: 'Upload Photo', exact: true })).toBeEnabled();
}
async function choosePhoto(page) {
  await page
    .locator('#photoFile')
    .setInputFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: createPhotoPng() });
  await expect(page.locator('#photoStatus')).toContainText('Preview ready.');
  await expect(page.getByRole('img', { name: 'Your profile photo' })).toBeVisible();
}

test('shows a circular initials placeholder and cancelling a preview does not save it', async ({
  page,
}) => {
  await openProfile(page);
  await expect(page.locator('#photoInitials')).toHaveText('DP');
  await expect(page.locator('#profilePhoto')).toBeHidden();
  expect(
    await page
      .locator('.profile-photo-circle')
      .evaluate((node) => getComputedStyle(node).borderRadius),
  ).toBe('50%');
  await choosePhoto(page);
  await page.getByRole('button', { name: 'Cancel Photo', exact: true }).click();
  await expect(page.locator('#profilePhoto')).toBeHidden();
  await expect(page.locator('#photoInitials')).toBeVisible();
  expect((await page.request.get('/api/patients/me/photo')).status()).toBe(404);
});
test('uploads a photo, reloads it from the account and removes it', async ({ page }, testInfo) => {
  await openProfile(page);
  await choosePhoto(page);
  await page.getByRole('button', { name: 'Save Photo', exact: true }).click();
  await expect(page.locator('#photoStatus')).toHaveText('Profile photo updated.');
  await expect(page.locator('#patientHeaderPhoto')).toBeVisible();
  await expect(page.locator('#patientHeaderInitials')).toBeHidden();
  await page.reload();
  await expect(page.getByRole('img', { name: 'Your profile photo' })).toBeVisible();
  expect(await page.locator('#profilePhoto').evaluate((image) => image.naturalWidth)).toBe(512);
  expect((await page.request.get('/api/patients/me/photo')).headers()['content-type']).toBe(
    'image/jpeg',
  );
  await page.getByRole('button', { name: 'Edit Profile', exact: true }).click();
  await page.getByLabel('Full Name', { exact: true }).fill('Unsaved Name');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Your profile photo' })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('circular-profile-photo.png'),
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Remove Photo', exact: true }).click();
  await expect(page.locator('#photoStatus')).toHaveText('Profile photo removed.');
  await expect(page.locator('#patientHeaderPhoto')).toBeHidden();
  await expect(page.locator('#patientHeaderInitials')).toBeVisible();
  await expect(page.locator('#photoInitials')).toBeVisible();
  await page.reload();
  await expect(page.locator('#profilePhoto')).toBeHidden();
});

test('saved header photo follows patient navigation and falls back to initials on load failure', async ({
  page,
}) => {
  await openProfile(page);
  await choosePhoto(page);
  await page.getByRole('button', { name: 'Save Photo', exact: true }).click();
  await expect(page.locator('#patientHeaderPhoto')).toBeVisible();
  for (const route of ['/booking.html', '/my-appointments.html', '/patient-dashboard.html']) {
    await page.goto(route);
    await expect(page.locator('#patientHeaderPhoto')).toBeVisible();
    await expect(page.locator('#patientHeaderPhoto')).toHaveAttribute(
      'src',
      /^\/api\/patients\/me\/photo\?v=/,
    );
  }
  await page.route('**/api/patients/me/photo?*', (route) =>
    route.fulfill({ status: 404, body: '' }),
  );
  await page.goto('/booking.html');
  await expect(page.locator('#patientHeaderInitials')).toBeVisible();
  await expect(page.locator('#patientHeaderPhoto')).toBeHidden();
});
test('rejects unsupported files and oversized originals without saving them', async ({ page }) => {
  await openProfile(page);
  await page.locator('#photoFile').setInputFiles({
    name: 'document.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a photo'),
  });
  await expect(page.locator('#photoStatus')).toContainText('Choose a JPG, PNG or WebP');
  await page.locator('#photoFile').setInputFiles({
    name: 'large.png',
    mimeType: 'image/png',
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  });
  await expect(page.locator('#photoStatus')).toContainText('no larger than 5 MB');
  await expect(page.getByRole('button', { name: 'Save Photo', exact: true })).toBeHidden();
  expect((await page.request.get('/api/patients/me/photo')).status()).toBe(404);
});
