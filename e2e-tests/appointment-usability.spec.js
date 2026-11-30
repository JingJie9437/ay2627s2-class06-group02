const { test, expect } = require('@playwright/test');
const { PASSWORD, DATE, bookingFor } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');
const { pool, createFixture, removeFixture } = createBrowserDbFixtures();
let fixture;
test.beforeEach(async () => {
  fixture = await createFixture();
});
test.afterEach(() => removeFixture(fixture));
test.afterAll(() => pool.end());
async function login(page) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[0].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/patient-dashboard.html$/);
}
async function book(page, time) {
  const r = await page.request.post('/api/appointments', { data: bookingFor(fixture, time) });
  expect(r.status()).toBe(201);
  return (await r.json()).appointment.appointmentId;
}
test('search, status filters and date sorting retain records; history is readable', async ({
  page,
}) => {
  await login(page);
  const id = await book(page, '10:00');
  const later = await book(page, '12:00');
  expect((await page.request.post('/api/appointments/' + later + '/cancel')).status()).toBe(200);
  await page.goto('/my-appointments.html');
  await expect(page.locator('#appointmentsBody tr')).toHaveCount(2);
  await page.getByLabel('Show', { exact: true }).selectOption('CANCELLED');
  await expect(page.locator('#appointmentsBody tr')).toHaveCount(1);
  await expect(page.locator('#appointmentsBody tr')).toHaveAttribute(
    'data-appointment-id',
    String(later),
  );
  await page.getByLabel('Show', { exact: true }).selectOption('upcoming');
  await expect(page.locator('#appointmentsBody tr')).toHaveCount(1);
  await expect(page.locator('#appointmentsBody tr')).toHaveAttribute(
    'data-appointment-id',
    String(id),
  );
  await page.getByLabel('Search appointments').fill('no match');
  await expect(page.locator('#appointmentStatus')).toHaveText(
    'No appointments match your filters.',
  );
  await page.getByLabel('Search appointments').fill('');
  await page.getByLabel('Show', { exact: true }).selectOption('all');
  await page.getByLabel('Date order').selectOption('asc');
  await expect(page.locator('#appointmentsBody tr').first()).toContainText('10:00');
  await page
    .locator('tr[data-appointment-id="' + later + '"]')
    .getByRole('button', { name: 'View', exact: true })
    .click();
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await expect(page.locator('#historyEntries li')).toHaveCount(2);
  await page.getByRole('button', { name: 'Close history', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#historyDialog')).not.toBeVisible();
});
test('reschedule compares original and chosen time, retries availability without submitting', async ({
  page,
}) => {
  await login(page);
  await book(page, '10:00');
  await page.goto('/my-appointments.html');
  let fail = true;
  await page.route('**/api/appointments/availability?*', (route) =>
    fail ? route.fulfill({ status: 503, json: { error: 'Temporary outage' } }) : route.continue(),
  );
  await openDetails(page);
  await page.getByRole('button', { name: 'Reschedule', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Retry available times', exact: true }),
  ).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry available times', exact: true }).click();
  await expect(page.locator('#rescheduleTime')).toBeEnabled();
  await page.getByLabel('New Time', { exact: true }).selectOption('12:00');
  await expect(page.locator('#rescheduleComparison')).toContainText(
    'Original: ' + DATE + ', 10:00. New: ' + DATE + ', 12:00',
  );
  await page.getByRole('button', { name: 'Back', exact: true }).click();
});
test('appointment list retries after a failed load', async ({ page }) => {
  await login(page);
  await book(page, '10:00');
  let fail = true;
  await page.route('**/api/appointments/me', (r) =>
    fail ? r.fulfill({ status: 503, json: { error: 'Unavailable' } }) : r.continue(),
  );
  await page.goto('/my-appointments.html');
  await expect(
    page.getByRole('button', { name: 'Retry loading appointments', exact: true }),
  ).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry loading appointments', exact: true }).click();
  await expect(page.locator('#appointmentsBody tr')).toHaveCount(1);
});
test('password visibility is opt-in and resets on dialog close', async ({ page }) => {
  await login(page);
  await page.goto('/profile.html');
  await page.getByRole('button', { name: 'Change Password', exact: true }).click();
  const input = page.getByLabel('Current Password', { exact: true });
  await expect(input).toHaveAttribute('type', 'password');
  await input.fill(PASSWORD);
  await page.getByRole('button', { name: 'Show Current Password', exact: true }).click();
  await expect(input).toHaveAttribute('type', 'text');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Change Password', exact: true }).click();
  await expect(input).toHaveAttribute('type', 'password');
  await expect(input).toHaveValue('');
});
test('booking review precedes detailed saved confirmation', async ({ page }) => {
  await login(page);
  await page.goto('/booking.html');
  await page.locator('#serviceCards .choice-card[data-id="' + fixture.service + '"]').click();
  await page.locator('#doctorCards .choice-card[data-id="' + fixture.doctors[0] + '"]').click();
  await page.locator('.calendar-day[data-date="' + DATE + '"]').click();
  await page.getByRole('button', { name: '10:00', exact: true }).click();
  await page.locator('#submitButton').click();
  await expect(page.locator('#reviewDetails dt')).toHaveText([
    'Service:',
    'Doctor:',
    'Date:',
    'Time:',
    'Duration:',
  ]);
  await expect(page.locator('#reviewDetails dd').nth(3)).toHaveText('10:00–10:30');
  await expect(page.locator('#reviewDetails dd').nth(4)).toHaveText('30 Minutes');
  await expect(page.locator('#reviewDetails')).not.toContainText('Singapore time');
  await expect(page.locator('#reviewDetails')).not.toContainText('blocks');
  await page.locator('#confirmBooking').click();
  await expect(page).toHaveURL(/my-appointments\.html$/);
  await expect(page.locator('#appointmentsBody tr')).toHaveCount(1);
  await expect(page.getByRole('columnheader', { name: 'Appointment ID', exact: true })).toHaveCount(
    0,
  );
  await openDetails(page);
  await expect(page.locator('#appointmentDetails dd').nth(3)).toHaveText('10:00–10:30');
  await expect(page.locator('#appointmentDetails dd').nth(4)).toHaveText('30 Minutes');
  await expect(page.locator('body')).not.toContainText('Singapore time');
});

test('keyboard skip link reaches the main content and catalog failures retry in place', async ({
  page,
}) => {
  await login(page);
  let serviceFail = true,
    doctorFail = true;
  await page.route('**/api/services', (r) =>
    serviceFail ? r.fulfill({ status: 503, json: { error: 'Temporary outage' } }) : r.continue(),
  );
  await page.route('**/api/doctors?*', (r) =>
    doctorFail ? r.fulfill({ status: 503, json: { error: 'Temporary outage' } }) : r.continue(),
  );
  await page.goto('/booking.html');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#mainContent')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Retry services', exact: true })).toBeVisible();
  serviceFail = false;
  await page.getByRole('button', { name: 'Retry services', exact: true }).click();
  await page.locator('#serviceCards .choice-card[data-id="' + fixture.service + '"]').click();
  await expect(page.getByRole('button', { name: 'Retry doctors', exact: true })).toBeVisible();
  doctorFail = false;
  await page.getByRole('button', { name: 'Retry doctors', exact: true }).click();
  await expect(
    page.locator('#doctorCards .choice-card[data-id="' + fixture.doctors[0] + '"]'),
  ).toBeVisible();
});

async function openDetails(page) {
  if (!(await page.locator('#appointmentDetailsDialog').isVisible()))
    await page.getByRole('button', { name: 'View', exact: true }).first().click();
}

test('cancellation uses a dialog, supports Escape and retries failure without duplicate writes', async ({
  page,
}) => {
  await login(page);
  const id = await book(page, '10:00');
  await page.goto('/my-appointments.html');
  await expect(page.locator('#appointmentsBody tr button')).toHaveText(['View']);
  await openDetails(page);
  await page.getByRole('button', { name: 'Cancel Appointment', exact: true }).click();
  await expect(page.locator('#cancelAppointmentDialog')).toBeVisible();
  await page.keyboard.press('Escape');
  expect((await (await page.request.get('/api/appointments/me')).json())[0].status).toBe('BOOKED');
  let fail = true,
    writes = 0,
    release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/api/appointments/' + id + '/cancel', async (route) => {
    writes++;
    if (fail) return route.fulfill({ status: 503, json: { error: 'Please try again.' } });
    await gate;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Cancel Appointment', exact: true }).click();
  await page.locator('#confirmAppointmentCancellation').click();
  await expect(page.locator('#cancelAppointmentStatus')).toHaveText('Please try again.');
  await expect(page.locator('#confirmAppointmentCancellation')).toBeEnabled();
  fail = false;
  await page.locator('#confirmAppointmentCancellation').click();
  await expect(page.locator('#confirmAppointmentCancellation')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('#cancelAppointmentDialog')).toBeVisible();
  release();
  await expect(page.locator('#appointmentStatus')).toHaveText(
    'Appointment cancelled successfully.',
  );
  expect(writes).toBe(2);
  await expect(page.locator('#appointmentsBody')).toContainText('CANCELLED');
  await openDetails(page);
  await expect(page.getByRole('button', { name: 'Reschedule', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel Appointment', exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole('button', { name: 'History', exact: true })).toBeVisible();
});
