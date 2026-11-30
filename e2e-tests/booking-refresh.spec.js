const { test, expect } = require('@playwright/test');
const { getBookingWindow } = require('../src/validators/appointmentWindow');
const { DATE, PASSWORD } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');
const { pool, createFixture, resetFixture, closeFixture } = createBrowserDbFixtures();
let fixture;
test.beforeAll(async () => {
  fixture = await createFixture();
});
test.afterAll(async () => {
  await closeFixture(fixture);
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

test('returning from the background closes stale review and coalesces focus/visibility refresh', async ({
  page,
}) => {
  await page.clock.install();
  await chooseDoctor(page);
  await page.getByRole('button', { name: '10:00', exact: true }).click();
  await page.getByRole('button', { name: 'Review Appointment', exact: true }).click();
  await expect(page.locator('#bookingReview')).toBeVisible();
  await pool.query(
    'INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time,duration_minutes) VALUES($1,$2,$3,$4,$5,30)',
    [fixture.users[1].id, fixture.service, fixture.doctors[0], DATE, '10:00'],
  );
  await page.clock.fastForward(1500);
  let refreshes = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/appointments/availability?')) refreshes++;
  });
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('#bookingReview')).not.toBeVisible();
  await expect(page.locator('#availabilityPanel')).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByRole('button', { name: '10:00', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '10:15', exact: true })).toHaveCount(0);
  await expect(page.locator('#submitButton')).toBeDisabled();
  expect(refreshes).toBe(1);
});
test('Singapore midnight refreshes the booking window and invalidates review', async ({ page }) => {
  const today = getBookingWindow().minDate;
  await page.clock.install({ time: new Date(today + 'T23:59:50+08:00') });
  // Register the application's midnight timer after installing the simulated clock.
  await page.reload();
  let requests = 0;
  await page.route('**/api/appointments/availability?**', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    if (requests++ > 0) {
      data.minDate = new Date(Date.parse(today + 'T00:00:00Z') + 86400000)
        .toISOString()
        .slice(0, 10);
      data.maxDate = new Date(Date.parse(DATE + 'T00:00:00Z') + 86400000)
        .toISOString()
        .slice(0, 10);
    }
    await route.fulfill({ response, json: data });
  });
  await chooseDoctor(page);
  await page.getByRole('button', { name: '10:00', exact: true }).click();
  await page.getByRole('button', { name: 'Review Appointment', exact: true }).click();
  await page.clock.fastForward(60000);
  await expect(page.locator('#bookingReview')).not.toBeVisible();
  await expect(page.locator('#message')).toContainText('clinic date has changed');
  await expect(page.locator('#availabilityPanel')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#submitButton')).toBeDisabled();
  expect(requests).toBe(2);
});
test('return events do not interrupt an appointment confirmation already in progress', async ({
  page,
}) => {
  await page.clock.install();
  await chooseDoctor(page);
  await page.getByRole('button', { name: '10:00', exact: true }).click();
  await page.getByRole('button', { name: 'Review Appointment', exact: true }).click();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/api/appointments', async (route) => {
    if (route.request().method() === 'POST') await gate;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Confirm Booking', exact: true }).click();
  await expect(page.locator('#confirmBooking')).toBeDisabled();
  let refreshes = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/appointments/availability?')) refreshes++;
  });
  await page.clock.fastForward(1500);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#bookingReview')).toBeVisible();
  expect(refreshes).toBe(0);
  release();
  await expect(page).toHaveURL(/my-appointments\.html$/);
});
