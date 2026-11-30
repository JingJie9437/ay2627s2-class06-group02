const { test, expect } = require('@playwright/test');
const { PASSWORD, bookingFor } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');
const db = createBrowserDbFixtures();
let fixture;
test.beforeEach(async () => {
  fixture = await db.createFixture();
});
test.afterEach(() => db.removeFixture(fixture));
test.afterAll(() => db.pool.end());
async function login(page) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[0].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/patient-dashboard.html$/);
  await expect(page.locator('#profileStatus')).toHaveText('Your patient dashboard is ready.');
}
for (const width of [1440, 375])
  test(
    'Ryan dashboard shows live account, appointment and notification cards at ' + width + 'px',
    async ({ page }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      await login(page);
      await expect(
        page.getByRole('heading', { name: 'Patient dashboard', exact: true }),
      ).toBeVisible();
      await expect(page.locator('#metric-appointments')).toHaveText('0');
      await expect(page.locator('#metric-queue')).toHaveText('0');
      await expect(page.locator('#account-email')).toHaveText(fixture.users[0].email);
      expect(
        (await page.request.post('/api/appointments', { data: bookingFor(fixture) })).status(),
      ).toBe(201);
      await page.getByRole('button', { name: 'Refresh dashboard', exact: true }).click();
      await expect(page.locator('#metric-appointments')).toHaveText('1');
      await expect(page.locator('#appointmentStatus')).toContainText('10:00');
      await expect(page.locator('#metric-unread')).toHaveText('1');
      await expect(page.locator('#recent-notifications li')).toHaveCount(1);
      await expect(
        page.getByRole('navigation', { name: 'Patient navigation' }).locator('[aria-current=page]'),
      ).toHaveText('Dashboard');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({ path: info.outputPath('ryan-dashboard.png'), fullPage: true });
    },
  );
test('dashboard recovers appointment errors without hiding account and notifications', async ({
  page,
}) => {
  await login(page);
  expect(
    (await page.request.post('/api/appointments', { data: bookingFor(fixture) })).status(),
  ).toBe(201);
  await page.route('**/api/appointments/me', (r) =>
    r.fulfill({ status: 503, json: { error: 'Appointments temporarily unavailable.' } }),
  );
  await page.reload();
  await expect(page.locator('#appointmentStatus')).toHaveText(
    'Appointments temporarily unavailable.',
  );
  await expect(page.locator('#account-email')).toHaveText(fixture.users[0].email);
  await expect(page.locator('#metric-unread')).toHaveText('1');
  await page.unroute('**/api/appointments/me');
  await page.getByRole('button', { name: 'Refresh dashboard', exact: true }).click();
  await expect(page.locator('#metric-appointments')).toHaveText('1');
  await expect(page.locator('#appointmentStatus')).toContainText('10:00');
});
test('dashboard queue card follows reception check-in, called and completed states', async ({
  page,
  playwright,
  baseURL,
}) => {
  await login(page);
  const admin = await playwright.request.newContext({ baseURL });
  try {
    expect(
      (
        await admin.post('/api/auth/login', {
          data: { identifier: fixture.users[2].email, password: PASSWORD },
        })
      ).status(),
    ).toBe(200);
    const id = (
      await db.pool.query(
        "INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time,duration_minutes) VALUES($1,$2,$3,(clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date,'00:00',30) RETURNING appointment_id",
        [fixture.users[0].id, fixture.service, fixture.doctors[0]],
      )
    ).rows[0].appointment_id;
    const checked = await admin.post('/api/admin/appointments/' + id + '/check-in');
    expect(checked.status()).toBe(200);
    const ticket = (await checked.json()).ticket;
    await page.getByRole('button', { name: 'Refresh dashboard', exact: true }).click();
    await expect(page.locator('#metric-queue')).toHaveText('1');
    await expect(page.locator('#currentQueueTitle')).toContainText('Waiting');
    expect(
      (
        await admin.post('/api/admin/queue/call-next', {
          data: { serviceId: fixture.service, ticketId: ticket.ticket_id, roomNumber: 1 },
        })
      ).status(),
    ).toBe(200);
    await page.getByRole('button', { name: 'Refresh dashboard', exact: true }).click();
    await expect(page.locator('#currentQueueTitle')).toContainText('Called');
    await expect(page.locator('#queueStatus')).toContainText('Please proceed');
    await expect(page.locator('#recent-notifications li')).toHaveCount(1);
    expect((await admin.post('/api/admin/queue/' + ticket.ticket_id + '/complete')).status()).toBe(
      200,
    );
    await page.getByRole('button', { name: 'Refresh dashboard', exact: true }).click();
    await expect(page.locator('#metric-queue')).toHaveText('0');
    await expect(page.locator('#currentQueueTitle')).toContainText('Completed');
  } finally {
    await admin.dispose();
  }
});
