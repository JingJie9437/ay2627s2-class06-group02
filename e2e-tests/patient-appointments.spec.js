const { test, expect } = require('@playwright/test');
const jwt = require('jsonwebtoken');
const { DATE, NEXT_DATE, PASSWORD, bookingFor } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');

const { pool, createFixture, resetFixture, closeFixture } = createBrowserDbFixtures();

let fixture;
test.beforeAll(async () => {
  fixture = await createFixture();
});
test.beforeEach(async () => resetFixture(fixture));
test.afterAll(() => closeFixture(fixture));

async function login(page, index = 0) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[index].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/patient-dashboard\.html$/);
  await expect(page.locator('#profileStatus')).toHaveText('Your patient dashboard is ready.');
}

async function chooseVisit(page, serviceId = fixture.service, doctorId = fixture.doctors[0]) {
  await page.goto('/booking.html');
  await page.locator('#serviceCards .choice-card[data-id="' + serviceId + '"]').click();
  await page.locator('#doctorCards .choice-card[data-id="' + doctorId + '"]').click();
  await page.locator('.calendar-day[data-date="' + DATE + '"]').click();
}

test('Member 1 admin dialogs update the availability and duration used by patient booking', async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[2].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\.html$/);

  const serviceName = (
    await pool.query('SELECT name FROM services WHERE service_id=$1', [fixture.service])
  ).rows[0].name;
  await page.goto('/admin-services.html');
  await page.getByRole('searchbox', { name: 'Search services' }).fill(serviceName);
  await page
    .locator('#servicesTable tr')
    .filter({ hasText: serviceName })
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  await page.getByLabel('Duration (minutes)', { exact: true }).selectOption('45');
  const savedService = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/admin/services/${fixture.service}`) &&
      response.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  expect((await savedService).status()).toBe(200);
  await expect(page.getByRole('dialog')).not.toBeVisible();

  await page.goto('/admin-schedules.html');
  await page.locator('#scheduleDoctorFilter').selectOption(String(fixture.doctors[0]));
  await page
    .locator('#schedulesTable tr')
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  await page.getByLabel('Start Time', { exact: true }).fill('09:00');
  const savedSchedule = page.waitForResponse(
    (response) =>
      response.url().includes('/api/admin/doctor-schedules/') &&
      response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  expect((await savedSchedule).status()).toBe(200);

  const context = await browser.newContext({ baseURL });
  try {
    const patient = await context.newPage();
    await login(patient);
    await chooseVisit(patient);
    await expect(patient.getByRole('button', { name: '08:00', exact: true })).toHaveCount(0);
    await patient.getByRole('button', { name: '10:00', exact: true }).click();
    await patient.getByRole('button', { name: 'Review Appointment', exact: true }).click();
    await expect(patient.locator('#reviewDetails')).toContainText('45');
    await patient.getByRole('button', { name: 'Confirm Booking', exact: true }).click();
    await expect(patient).toHaveURL(/my-appointments\.html$/);
    const record = (
      await pool.query('SELECT duration_minutes FROM appointments WHERE user_id=$1 AND status=$2', [
        fixture.users[0].id,
        'BOOKED',
      ])
    ).rows[0];
    expect(record.duration_minutes).toBe(45);
  } finally {
    await context.close();
  }
});

async function reviewBooking(page, time = '10:00') {
  await chooseVisit(page);
  await page.getByRole('button', { name: time, exact: true }).click();
  await page.getByRole('button', { name: 'Review Appointment', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('#reviewDetails')).toContainText(DATE);
}

test('patients are redirected away from every admin page', async ({ page }) => {
  await login(page);
  for (const path of ['/admin-services.html', '/admin-doctors.html', '/admin-schedules.html']) {
    await page.goto(path);
    await expect(page).toHaveURL(/patient-dashboard\.html$/);
    await expect(page.getByText('ADMIN PORTAL', { exact: true })).toHaveCount(0);
  }
});

for (const [duration, occupied, end] of [
  [15, ['13:30'], '13:45'],
  [30, ['13:30', '13:45'], '14:00'],
  [45, ['13:30', '13:45', '14:00'], '14:15'],
]) {
  test(`${duration}-minute booking reserves ${duration / 15} blocks and cancellation releases them`, async ({
    page,
    browser,
    baseURL,
  }) => {
    await pool.query('UPDATE services SET duration_minutes=$1 WHERE service_id=$2', [
      duration,
      fixture.service,
    ]);
    await login(page);
    await reviewBooking(page, '13:30');
    await expect(page.locator('#bookingSummary')).toContainText(`13:30–${end}`);
    await expect(page.locator('#reviewDetails')).toContainText(`13:30–${end}`);
    await expect(page.locator('#reviewDetails')).toContainText(`${duration} Minutes`);
    await page.getByRole('button', { name: 'Confirm Booking', exact: true }).click();
    await expect(page).toHaveURL(/my-appointments\.html$/);
    const appointment = (await (await page.request.get('/api/appointments/me')).json())[0];
    const otherContext = await browser.newContext({ baseURL });
    try {
      const otherPage = await otherContext.newPage();
      await login(otherPage, 1);
      await chooseVisit(otherPage);
      for (const time of occupied)
        await expect(otherPage.getByRole('button', { name: time, exact: true })).toHaveCount(0);
      await expect(otherPage.getByRole('button', { name: end, exact: true })).toBeVisible();
      expect(
        (await page.request.post(`/api/appointments/${appointment.appointmentId}/cancel`)).status(),
      ).toBe(200);
      await chooseVisit(otherPage);
      for (const time of occupied)
        await expect(otherPage.getByRole('button', { name: time, exact: true })).toBeVisible();
    } finally {
      await otherContext.close();
    }
  });
}

test('the three-step wizard shows service details, gender and only available quarter-hours', async ({
  page,
}, testInfo) => {
  await login(page);
  await page.goto('/booking.html');
  const service = page.locator(`#serviceCards .choice-card[data-id="${fixture.service}"]`);
  await expect(service).toContainText('30 minutes');
  await expect(page.locator('#doctorStep')).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath('wizard-services.png'), fullPage: true });
  await service.click();
  const doctor = page.locator(`#doctorCards .choice-card[data-id="${fixture.doctors[0]}"]`);
  await expect(doctor.locator('.choice-detail')).toHaveText('Female');
  await expect(page.locator('#doctorCards')).not.toContainText('General Practice');
  await page.screenshot({ path: testInfo.outputPath('wizard-doctors.png'), fullPage: true });
  await doctor.click();
  await page.locator(`.calendar-day[data-date="${DATE}"]`).click();
  await expect(page.locator('#submitButton')).toBeDisabled();
  const enabledDates = await page
    .locator('.calendar-day:not(:disabled)')
    .evaluateAll((nodes) => nodes.map((node) => node.dataset.date));
  expect(enabledDates).toEqual([DATE]);
  const times = await page.locator('.time-slot').allTextContents();
  expect(times).toContain('10:15');
  expect(times).not.toContain('17:45');
  for (const time of times) expect(Number(time.slice(3)) % 15).toBe(0);
  await page.getByRole('button', { name: '10:15', exact: true }).click();
  await expect(page.locator('#submitButton')).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('wizard-datetime.png'), fullPage: true });
  await page.getByRole('button', { name: 'Back to doctors', exact: false }).click();
  await page.locator(`#doctorCards .choice-card[data-id="${fixture.doctors[1]}"]`).click();
  await expect(page.locator('#submitButton')).toBeDisabled();
});

test('the calendar recovers from an availability error and fits a mobile screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.route('**/api/appointments/availability?**', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Availability temporarily unavailable.' }),
    }),
  );
  await page.goto('/booking.html');
  await page.locator(`#serviceCards .choice-card[data-id="${fixture.service}"]`).click();
  await page.locator(`#doctorCards .choice-card[data-id="${fixture.doctors[0]}"]`).click();
  await expect(page.locator('#message')).toContainText('Availability temporarily unavailable.');
  await page.unroute('**/api/appointments/availability?**');
  await page.getByRole('button', { name: 'Back to doctors', exact: false }).click();
  await page.locator(`#doctorCards .choice-card[data-id="${fixture.doctors[0]}"]`).click();
  await expect(page.getByRole('button', { name: '10:00', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('admin login opens the admin dashboard and all Member 1 pages', async ({ page }) => {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[2].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\.html$/);
  await expect(page.locator('#adminFeatures')).toBeVisible();
  for (const path of ['/admin-services.html', '/admin-doctors.html', '/admin-schedules.html']) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`${path.replace('.', '\\.')}$`));
    await expect(page.getByRole('navigation', { name: 'Admin navigation' })).toBeVisible();
    await expect(page.locator('.portal-label')).toHaveText('Admin Portal');
  }
});

test('books, views the next appointment, reschedules, cancels and logs out', async ({
  page,
}, testInfo) => {
  await login(page);
  await expect(page.locator('#appointmentStatus')).toHaveText('You have no upcoming appointments.');
  await reviewBooking(page);
  await page.getByRole('button', { name: 'Confirm Booking' }).click();
  await expect(page).toHaveURL(/my-appointments\.html$/);
  await expect(page.locator('#appointmentStatus')).toContainText(
    'Appointment booked successfully.',
  );
  await page.screenshot({ path: testInfo.outputPath('booking-confirmation.png'), fullPage: true });
  const appointment = (await (await page.request.get('/api/appointments/me')).json())[0];
  await page.goto('/patient-dashboard.html');
  await expect(page.locator('#appointmentStatus')).toContainText(
    `Appointment #${appointment.appointmentId}`,
  );
  await page.goto('/my-appointments.html');
  await openDetails(page);
  await page.getByRole('button', { name: 'Reschedule', exact: true }).click();
  await page.getByLabel('New Date').fill(NEXT_DATE);
  await page.getByLabel('New Time').selectOption('11:00');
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
  await openDetails(page);
  await page.getByRole('button', { name: 'Cancel Appointment', exact: true }).click();
  await page.locator('#confirmAppointmentCancellation').click();
  await expect(page.locator('#appointmentStatus')).toHaveText(
    'Appointment cancelled successfully.',
  );
  await expect(page.locator('#appointmentsBody')).toContainText('CANCELLED');
  await expect(page.getByRole('button', { name: 'Reschedule', exact: true })).toHaveCount(0);
  await page.goto('/patient-dashboard.html');
  await expect(page.locator('#appointmentStatus')).toHaveText('You have no upcoming appointments.');
  await page.getByRole('button', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/login\.html\?loggedOut=1$/);
  expect((await page.request.get('/api/appointments/me')).status()).toBe(401);
});

test('handles a slot taken after review without creating a duplicate appointment', async ({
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
    await login(page);
    await reviewBooking(page, '10:15');
    expect((await other.post('/api/appointments', { data: bookingFor(fixture) })).status()).toBe(
      201,
    );
    await page.getByRole('button', { name: 'Confirm Booking' }).click();
    await expect(page.locator('#message')).toHaveText(
      'Doctor already has an overlapping appointment. Please choose an available time.',
    );
    await expect(page.getByRole('button', { name: '10:15', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '10:30', exact: true })).toBeVisible();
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
  await page.goto('/my-appointments.html');
  const row = page.locator('#appointmentsBody tr').filter({ hasText: '10:00:00' });
  await row.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('button', { name: 'Reschedule', exact: true }).click();
  await page.getByLabel('New Time').selectOption('11:15');
  expect(
    (
      await page.request.post('/api/appointments', { data: bookingFor(fixture, '11:00', 1) })
    ).status(),
  ).toBe(201);
  await page.getByRole('button', { name: 'Confirm Reschedule' }).click();
  await expect(page.locator('#rescheduleStatus')).toHaveText(
    'You already have an overlapping appointment.',
  );
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(row).toContainText('10:00:00');
});

test('rescheduling offers only available quarter-hour times and keeps its current time selectable', async ({
  page,
}, testInfo) => {
  await login(page);
  const created = await page.request.post('/api/appointments', {
    data: bookingFor(fixture, '13:30'),
  });
  expect(created.status()).toBe(201);
  const appointment = (await created.json()).appointment;
  await page.goto('/my-appointments.html');
  await openDetails(page);
  await page.getByRole('button', { name: 'Reschedule', exact: true }).click();
  const time = page.getByLabel('New Time');
  await expect(time).toHaveValue('13:30');
  const options = await time
    .locator('option')
    .evaluateAll((nodes) => nodes.map((option) => option.value).filter(Boolean));
  expect(options).toContain('13:30');
  expect(options).toContain('13:45');
  expect(options).not.toContain('13:31');
  for (const option of options) expect(Number(option.slice(3)) % 15).toBe(0);
  await expect(page.getByLabel('New Date')).toHaveAttribute('max', DATE);
  await page.screenshot({
    path: testInfo.outputPath('reschedule-quarter-hours.png'),
    fullPage: true,
  });
  await time.selectOption('14:15');
  await page.getByRole('button', { name: 'Confirm Reschedule', exact: true }).click();
  await expect(page.locator('#appointmentStatus')).toHaveText(
    'Appointment rescheduled successfully.',
  );
  const updated = (await (await page.request.get('/api/appointments/me')).json()).find(
    (row) => row.appointmentId === appointment.appointmentId,
  );
  expect(updated.appointmentTime).toBe('14:15:00');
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
  await openDetails(page);
  await page.getByRole('button', { name: 'Cancel Appointment', exact: true }).click();
  await page.locator('#dismissAppointmentCancellation').click();
  await expect(page.locator('#cancelAppointmentDialog')).not.toBeVisible();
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

test('patient browser books the service, doctor and schedule created through Member 1 APIs', async ({
  page,
  playwright,
  baseURL,
}) => {
  const admin = await playwright.request.newContext({ baseURL });
  let serviceId;
  let doctorId;
  const serviceName = `Browser clinic service ${fixture.service}`;
  const doctorName = `Dr Browser Integration ${fixture.service}`;
  try {
    expect(
      (
        await admin.post('/api/auth/login', {
          data: { identifier: fixture.users[2].email, password: PASSWORD },
        })
      ).status(),
    ).toBe(200);
    const service = await admin.post('/api/admin/services', {
      data: {
        name: serviceName,
        description: 'Cross-member browser verification',
        duration_minutes: 30,
      },
    });
    expect(service.status()).toBe(201);
    serviceId = (await service.json()).service_id;
    const doctor = await admin.post('/api/admin/doctors', {
      data: { name: doctorName, specialisation: 'General Practice', gender: 'Female' },
    });
    expect(doctor.status()).toBe(201);
    doctorId = (await doctor.json()).doctor_id;
    expect(
      (
        await admin.post(`/api/admin/doctors/${doctorId}/services`, {
          data: { service_id: serviceId },
        })
      ).status(),
    ).toBe(201);
    expect(
      (
        await admin.post('/api/admin/doctor-schedules', {
          data: { doctor_id: doctorId, date: DATE, start_time: '09:00', end_time: '17:00' },
        })
      ).status(),
    ).toBe(201);
    await login(page);
    await chooseVisit(page, serviceId, doctorId);
    await page.getByRole('button', { name: '10:00', exact: true }).click();
    await page.getByRole('button', { name: 'Review Appointment', exact: true }).click();
    await expect(page.locator('#reviewDetails')).toContainText(serviceName);
    await expect(page.locator('#reviewDetails')).toContainText(doctorName);
    await page.getByRole('button', { name: 'Confirm Booking' }).click();
    await expect(page).toHaveURL(/my-appointments\.html$/);
    await expect(page.locator('#appointmentStatus')).toContainText(
      'Appointment booked successfully.',
    );
    await page.goto('/my-appointments.html');
    await expect(page.locator('#appointmentsBody')).toContainText(serviceName);
    await expect(page.locator('#appointmentsBody')).toContainText(doctorName);
    await openDetails(page);
    await page.getByRole('button', { name: 'Reschedule', exact: true }).click();
    await page.getByLabel('New Time').selectOption('11:00');
    await page.getByRole('button', { name: 'Confirm Reschedule' }).click();
    await expect(page.locator('#appointmentStatus')).toHaveText(
      'Appointment rescheduled successfully.',
    );
    await expect(page.locator('#appointmentsBody')).toContainText('11:00:00');
    await openDetails(page);
    await page.getByRole('button', { name: 'Cancel Appointment', exact: true }).click();
    await page.locator('#confirmAppointmentCancellation').click();
    await expect(page.locator('#appointmentsBody')).toContainText('CANCELLED');
  } finally {
    await admin.dispose();
    if (serviceId) {
      await pool.query('DELETE FROM appointments WHERE service_id=$1 AND user_id=$2', [
        serviceId,
        fixture.users[0].id,
      ]);
    }
    if (doctorId) {
      await pool.query('DELETE FROM doctor_schedules WHERE doctor_id=$1', [doctorId]);
      await pool.query('DELETE FROM doctor_services WHERE doctor_id=$1', [doctorId]);
      await pool.query('DELETE FROM doctors WHERE doctor_id=$1', [doctorId]);
    }
    if (serviceId) await pool.query('DELETE FROM services WHERE service_id=$1', [serviceId]);
  }
});

async function openDetails(page) {
  if (!(await page.locator('#appointmentDetailsDialog').isVisible()))
    await page.getByRole('button', { name: 'View', exact: true }).first().click();
}
