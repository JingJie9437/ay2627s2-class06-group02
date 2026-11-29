const { test, expect } = require('@playwright/test');
const {
  pool,
  DATE,
  PASSWORD,
  createFixture,
  resetFixture,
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
test.beforeEach(async ({ page }) => {
  await resetFixture(fixture);
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[0].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/patient-dashboard\.html$/);
  await page.goto('/booking.html');
});
async function chooseDoctor(page, index = 0) {
  await page.locator(`#serviceCards [data-id="${fixture.service}"]`).click();
  await page.locator(`#doctorCards [data-id="${fixture.doctors[index]}"]`).click();
}

test('refresh clears stale selection, prevents review while loading and removes newly occupied blocks', async ({
  page,
}) => {
  await chooseDoctor(page);
  await page.getByRole('button', { name: '10:00', exact: true }).click();
  await expect(page.locator('#submitButton')).toBeEnabled();
  await page.evaluate(() => {
    window.previousSlot = [...document.querySelectorAll('.time-slot')].find(
      (button) => button.textContent === '10:00',
    );
  });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/api/appointments/availability?**', async (route) => {
    await gate;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Refresh availability', exact: true }).click();
  await expect(page.locator('#availabilityPanel')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#timeSlots .time-slot')).toHaveCount(0);
  await expect(page.locator('#submitButton')).toBeDisabled();
  await page.evaluate(() => window.previousSlot.click());
  await expect(page.locator('#submitButton')).toBeDisabled();
  await pool.query(
    'INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time,duration_minutes) VALUES($1,$2,$3,$4,$5,30)',
    [fixture.users[1].id, fixture.service, fixture.doctors[0], DATE, '10:00'],
  );
  release();
  await expect(page.locator('#availabilityPanel')).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByRole('button', { name: '10:00', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '10:15', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '10:30', exact: true }).click();
  await expect(page.locator('#submitButton')).toBeEnabled();
});
test('availability can be retried in place after a network error', async ({ page }) => {
  await page.route('**/api/appointments/availability?**', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Temporarily unavailable.' }),
    }),
  );
  await chooseDoctor(page);
  await expect(page.locator('#availabilityStatus')).toContainText('retry');
  await expect(page.locator('#submitButton')).toBeDisabled();
  await page.unroute('**/api/appointments/availability?**');
  await page.getByRole('button', { name: 'Refresh availability', exact: true }).click();
  await expect(page.getByRole('button', { name: '10:00', exact: true })).toBeVisible();
  await expect(page.locator('#calendarDays button:not(:disabled)')).toHaveCount(1);
});
test('a slow response for the previous doctor cannot overwrite the current doctor', async ({
  page,
}) => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let intercepted;
  const waiting = new Promise((resolve) => {
    intercepted = resolve;
  });
  await page.route('**/api/appointments/availability?**', async (route) => {
    if (
      new URL(route.request().url()).searchParams.get('doctorId') === String(fixture.doctors[0])
    ) {
      intercepted();
      await gate;
    }
    await route.continue();
  });
  await chooseDoctor(page);
  await waiting;
  await page.getByRole('button', { name: 'Back to doctors', exact: true }).click();
  await page.locator(`#doctorCards [data-id="${fixture.doctors[1]}"]`).click();
  await expect(page.locator('#availabilityPanel')).toHaveAttribute('aria-busy', 'false');
  const before = await page.locator('#selectedVisit').textContent();
  const oldResponse = page.waitForResponse((response) =>
    response.url().includes(`doctorId=${fixture.doctors[0]}`),
  );
  release();
  await oldResponse;
  await expect(page.locator('#selectedVisit')).toHaveText(before);
  await expect(page.getByRole('button', { name: '10:00', exact: true })).toBeVisible();
});
