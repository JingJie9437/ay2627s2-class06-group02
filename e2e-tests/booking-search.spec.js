const { test, expect } = require('@playwright/test');
const { PASSWORD } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');
const { pool, createFixture, removeFixture } = createBrowserDbFixtures();
let fixture;
let extraService;
test.beforeAll(async () => {
  fixture = await createFixture();
  await pool.query('UPDATE services SET name=$1,description=$2 WHERE service_id=$3', [
    `Skin Review ${fixture.service}`,
    'Skin and allergy follow-up',
    fixture.service,
  ]);
  extraService = (
    await pool.query(
      'INSERT INTO services(name,description,duration_minutes) VALUES($1,$2,15) RETURNING service_id',
      [`Travel Vaccination ${fixture.service}`, 'Before travelling overseas'],
    )
  ).rows[0].service_id;
});
test.afterAll(async () => {
  await removeFixture(fixture);
  await pool.query('DELETE FROM services WHERE service_id=$1', [extraService]);
  await pool.end();
});

test('booking searches names/descriptions, handles no matches and retains filtering on back navigation', async ({
  page,
}) => {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[0].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/patient-dashboard\.html$/);
  await page.goto('/booking.html');
  const search = page.getByRole('searchbox', { name: 'Search services', exact: true });
  await expect(search).toBeEnabled();
  await search.fill('ALLERGY');
  await expect(page.locator('#serviceCards .choice-card')).toHaveCount(1);
  await expect(page.locator('#serviceSearchStatus')).toHaveText('1 matching service.');
  await page.locator(`#serviceCards [data-id="${fixture.service}"]`).click();
  await expect(page.locator('#doctorCards .choice-card')).toHaveCount(2);
  await page.getByRole('button', { name: 'Back to services', exact: false }).click();
  await expect(search).toHaveValue('ALLERGY');
  await search.fill('no such service <script>');
  await expect(page.locator('#serviceCards')).toHaveText('No services match your search.');
  await expect(page.locator('#serviceSearchStatus')).toHaveText('0 matching services.');
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await expect(search).toHaveValue('');
  await expect(page.locator(`#serviceCards [data-id="${extraService}"]`)).toBeVisible();
  await expect(page.locator(`#serviceCards [data-id="${fixture.service}"]`)).toBeVisible();
  await expect(search).toBeFocused();
});
