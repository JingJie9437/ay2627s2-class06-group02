const { test, expect } = require('@playwright/test');
const { PASSWORD } = require('../__tests__/helpers/qnext.fixtures');
const { createPhotoPng } = require('../__tests__/helpers/profilePhoto.fixture');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');
const db = createBrowserDbFixtures();
let fixture;
test.beforeEach(async () => {
  fixture = await db.createFixture();
});
test.afterEach(async () => {
  await db.removeFixture(fixture);
});
test.afterAll(() => db.pool.end());
async function login(page, index) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[index].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(index === 2 ? /dashboard.html$/ : /patient-dashboard.html$/);
}
const file = { name: 'clinic.png', mimeType: 'image/png', buffer: createPhotoPng() };
for (const kind of ['services', 'doctors'])
  test(
    'admin ' + kind + ' image persists in booking, removal restores circular fallback',
    async ({ page, browser }, info) => {
      await login(page, 2);
      await page.goto('/admin-' + kind + '.html');
      const id = kind === 'services' ? fixture.service : fixture.doctors[0];
      const name = (
        await db.pool.query(
          kind === 'services'
            ? 'SELECT name FROM services WHERE service_id=$1'
            : 'SELECT name FROM doctors WHERE doctor_id=$1',
          [id],
        )
      ).rows[0].name;
      await page.getByRole('searchbox').fill(name);
      await page
        .locator('#' + kind + 'Table tr')
        .filter({ hasText: name })
        .getByRole('button', { name: 'Edit', exact: true })
        .click();
      await page
        .getByLabel(kind === 'services' ? 'Service photo (optional)' : 'Doctor photo (optional)')
        .setInputFiles(file);
      await expect(page.locator('#catalogPhotoStatus')).toContainText('Photo ready');
      await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
      await expect(page.locator('#recordDialog')).not.toBeVisible();
      await page.reload();
      await page.getByRole('searchbox').fill(name);
      await expect(page.locator('#' + kind + 'Table .catalog-photo img')).toBeVisible();
      const context = await browser.newContext();
      const patient = await context.newPage();
      try {
        await login(patient, 0);
        await patient.goto('/booking.html');
        if (kind === 'doctors')
          await patient.locator('#serviceCards [data-id="' + fixture.service + '"]').click();
        const cards = kind === 'services' ? '#serviceCards' : '#doctorCards';
        const card = patient.locator(cards + ' [data-id="' + id + '"]');
        await expect(card.locator('.catalog-photo img')).toBeVisible();
        expect(
          await card.locator('.catalog-photo').evaluate((e) => getComputedStyle(e).borderRadius),
        ).toBe('50%');
        await patient.screenshot({
          path: info.outputPath(kind + '-booking-photo.png'),
          fullPage: true,
        });
        await page
          .locator('#' + kind + 'Table tr')
          .filter({ hasText: name })
          .getByRole('button', { name: 'Edit', exact: true })
          .click();
        await page.getByRole('button', { name: 'Remove Photo', exact: true }).click();
        await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
        await expect(page.locator('#recordDialog')).not.toBeVisible();
        await patient.reload();
        if (kind === 'doctors')
          await patient.locator('#serviceCards [data-id="' + fixture.service + '"]').click();
        await expect(card.locator('.catalog-photo img')).toBeHidden();
        await expect(card.locator('.catalog-photo span')).toBeVisible();
      } finally {
        await context.close();
      }
    },
  );
test('invalid photo is explained and closing the form discards the preview', async ({ page }) => {
  await login(page, 2);
  await page.goto('/admin-services.html');
  await page.getByRole('button', { name: 'Add Service', exact: false }).click();
  await page
    .getByLabel('Service photo (optional)')
    .setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
  await expect(page.locator('#catalogPhotoStatus')).not.toBeEmpty();
  await expect(page.locator('.catalog-photo-preview')).toBeHidden();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Add Service', exact: false }).click();
  await expect(page.locator('#catalogPhotoStatus')).toBeEmpty();
  await expect(page.locator('#catalogPhotoFile')).toHaveValue('');
});

for (const kind of ['services', 'doctors'])
  test(
    'add ' + kind + ' with photo and retry failed upload without duplicate record',
    async ({ page }) => {
      await login(page, 2);
      await page.goto('/admin-' + kind + '.html');
      const name = 'Photo test ' + Date.now();
      await page
        .getByRole('button', {
          name: kind === 'services' ? 'Add Service' : 'Add Doctor',
          exact: false,
        })
        .click();
      await page
        .getByLabel(kind === 'services' ? 'Service Name' : 'Doctor Name', { exact: true })
        .fill(name);
      if (kind === 'services')
        await page.getByLabel('Duration (minutes)', { exact: true }).selectOption('30');
      else {
        await page.getByLabel('Specialisation', { exact: true }).fill('General Practice');
        await page.getByLabel('Gender', { exact: true }).selectOption('Female');
      }
      await page
        .getByLabel(kind === 'services' ? 'Service photo (optional)' : 'Doctor photo (optional)')
        .setInputFiles(file);
      await expect(page.locator('#catalogPhotoStatus')).toContainText('Photo ready');
      let fail = true;
      await page.route('**/api/catalog-photos/' + kind + '/*', (route) =>
        route.request().method() === 'PUT' && fail
          ? route.fulfill({ status: 503, json: { error: 'Temporary upload failure' } })
          : route.continue(),
      );
      page.once('dialog', (dialog) => dialog.accept());
      await page.locator('#recordDialog button[type=submit]').click();
      await expect(page.locator('#recordDialogTitle')).toContainText('Edit');
      const id = await page
        .locator(kind === 'services' ? '#serviceForm' : '#doctorForm')
        .getAttribute('data-editing-id');
      expect(Number(id)).toBeGreaterThan(0);
      try {
        fail = false;
        await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
        await expect(page.locator('#recordDialog')).not.toBeVisible();
        const table = kind === 'services' ? 'services' : 'doctors';
        const key = kind === 'services' ? 'service_id' : 'doctor_id';
        expect(
          (await db.pool.query('SELECT ' + key + ' FROM ' + table + ' WHERE name=$1', [name]))
            .rowCount,
        ).toBe(1);
        expect((await page.request.get('/api/catalog-photos/' + kind + '/' + id)).status()).toBe(
          200,
        );
      } finally {
        if (kind === 'doctors') fixture.doctors.push(Number(id));
        else await db.pool.query('DELETE FROM services WHERE service_id=$1', [id]);
      }
    },
  );
