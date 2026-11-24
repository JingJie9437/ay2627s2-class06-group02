const { test, expect } = require('@playwright/test');
const jwt = require('jsonwebtoken');
const {
  pool,
  DATE,
  NEXT_DATE,
  PASSWORD,
  createFixture,
  resetFixture,
  removeFixture,
  bookingFor,
} = require('../__tests__/helpers/qnext.fixtures');

let fixture;
test.beforeAll(async () => {
  fixture = await createFixture();
});
test.beforeEach(async () => resetFixture(fixture));
test.afterAll(async () => {
  await removeFixture(fixture);
  await pool.end();
});

async function login(page, index = 0) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[index].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/patient-dashboard\.html$/);
  await expect(page.locator('#profileStatus')).toHaveText('Your patient dashboard is ready.');
}

async function reviewBooking(page, time = '10:00') {
  await page.goto('/booking.html');
  await page.getByLabel('1. Select Service').selectOption(String(fixture.service));
  await page.getByLabel('2. Select Doctor').selectOption(String(fixture.doctors[0]));
  await page.getByLabel('3. Appointment Date').fill(DATE);
  await page.getByLabel('4. Appointment Time').fill(time);
  await page.getByRole('button', { name: 'Request Appointment' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('#reviewDetails')).toContainText(DATE);
}

test('books, views the next appointment, reschedules, cancels and logs out', async ({
  page,
}, testInfo) => {
  await login(page);
  await expect(page.locator('#appointmentStatus')).toHaveText('You have no upcoming appointments.');
  await reviewBooking(page);
  await page.getByRole('button', { name: 'Confirm Booking' }).click();
  await expect(page.locator('#message')).toHaveText(/Appointment confirmed\. Reference: \d+/);
  await expect(page.locator('#message')).not.toContainText('undefined');
  await page.screenshot({ path: testInfo.outputPath('booking-confirmation.png'), fullPage: true });
  const appointment = (await (await page.request.get('/api/appointments/me')).json())[0];
  await page.goto('/patient-dashboard.html');
  await expect(page.locator('#appointmentStatus')).toContainText(
    `Appointment #${appointment.appointmentId}`,
  );
  await page.goto('/my-appointments.html');
  await page.getByRole('button', { name: 'Reschedule', exact: true }).click();
  await page.getByLabel('New Date').fill(NEXT_DATE);
  await page.getByLabel('New Time').fill('11:00');
  await page.getByRole('button', { name: 'Confirm Reschedule' }).click();
  await expect(page.locator('#appointmentStatus')).toHaveText(
    'Appointment rescheduled successfully.',
  );
  await expect(page.locator('#appointmentsBody')).toContainText(NEXT_DATE);
  await expect(page.locator('#appointmentsBody')).toContainText('11:00:00');
  await page.screenshot({
    path: testInfo.outputPath('rescheduled-appointment.png'),
    fullPage: true,
  });
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Cancel Appointment' }).click();
  await expect(page.locator('#appointmentStatus')).toHaveText(
    'Appointment cancelled successfully.',
  );
  await expect(page.locator('#appointmentsBody')).toContainText('CANCELLED');
  await expect(page.getByRole('button', { name: 'Reschedule', exact: true })).toHaveCount(0);
  await page.goto('/patient-dashboard.html');
  await expect(page.locator('#appointmentStatus')).toHaveText('You have no upcoming appointments.');
  await page.getByRole('button', { name: 'Log Out' }).click();
  await expect(page).toHaveURL(/login\.html\?loggedOut=1$/);
  expect((await page.request.get('/api/appointments/me')).status()).toBe(401);
});

test('shows a real booking conflict without creating an appointment', async ({
  page,
  playwright,
}, testInfo) => {
  const other = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL });
  try {
    expect(
      (
        await other.post('/api/auth/login', {
          data: { identifier: fixture.users[1].email, password: PASSWORD },
        })
      ).status(),
    ).toBe(200);
    expect((await other.post('/api/appointments', { data: bookingFor(fixture) })).status()).toBe(
      201,
    );
    await login(page);
    await reviewBooking(page, '10:15');
    await page.getByRole('button', { name: 'Confirm Booking' }).click();
    await expect(page.locator('#message')).toHaveText(
      'Doctor already has an overlapping appointment.',
    );
    expect(await (await page.request.get('/api/appointments/me')).json()).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('booking-conflict.png'), fullPage: true });
  } finally {
    await other.dispose();
  }
});

test('reschedule conflict leaves the original date and time intact', async ({ page }) => {
  await login(page);
  expect(
    (await page.request.post('/api/appointments', { data: bookingFor(fixture, '10:00') })).status(),
  ).toBe(201);
  expect(
    (
      await page.request.post('/api/appointments', { data: bookingFor(fixture, '11:00', 1) })
    ).status(),
  ).toBe(201);
  await page.goto('/my-appointments.html');
  const row = page.locator('#appointmentsBody tr').filter({ hasText: '10:00:00' });
  await row.getByRole('button', { name: 'Reschedule', exact: true }).click();
  await page.getByLabel('New Time').fill('11:15');
  await page.getByRole('button', { name: 'Confirm Reschedule' }).click();
  await expect(page.locator('#rescheduleStatus')).toHaveText(
    'You already have an overlapping appointment.',
  );
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(row).toContainText('10:00:00');
});

test('review back and dismissed cancellation do not mutate appointments', async ({ page }) => {
  await login(page);
  await reviewBooking(page);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  expect(await (await page.request.get('/api/appointments/me')).json()).toEqual([]);
  expect(
    (await page.request.post('/api/appointments', { data: bookingFor(fixture) })).status(),
  ).toBe(201);
  await page.goto('/my-appointments.html');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Cancel Appointment' }).click();
  await expect(page.locator('#appointmentsBody')).toContainText('BOOKED');
  expect((await (await page.request.get('/api/appointments/me')).json())[0].status).toBe('BOOKED');
});

test('edits a patient profile and displays the persisted name on the dashboard', async ({
  page,
}) => {
  await login(page);
  await page.goto('/profile.html');
  await page.getByRole('button', { name: 'Edit Profile' }).click();
  await page.getByLabel('Full Name').fill('Browser Test Patient');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.locator('#status')).toHaveText('Profile updated successfully.');
  await page.reload();
  await expect(page.getByLabel('Full Name')).toHaveValue('Browser Test Patient');
  await page.goto('/patient-dashboard.html');
  await expect(page.locator('#welcomeMessage')).toHaveText('Welcome, Browser Test Patient');
});

test('redirects anonymous and expired browser sessions to login', async ({
  page,
  context,
  baseURL,
}) => {
  await page.goto('/my-appointments.html');
  await expect(page).toHaveURL(/login\.html$/);
  await login(page);
  const expired = jwt.sign(
    { sub: String(fixture.users[0].id), role: 'PATIENT' },
    process.env.JWT_SECRET,
    { expiresIn: -1 },
  );
  await context.addCookies([
    { name: 'qnext_session', value: expired, url: baseURL, httpOnly: true, sameSite: 'Strict' },
  ]);
  await page.goto('/my-appointments.html');
  await expect(page).toHaveURL(/login\.html\?expired=1$/);
  await expect(page.locator('#formMessage')).toContainText('Your session has expired.');
});
