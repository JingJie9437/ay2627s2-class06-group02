const { test, expect } = require('@playwright/test');
const { randomInt, randomUUID } = require('crypto');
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
}
for (const width of [1440, 375])
  test(
    'notification inbox, unread badge and preferences work at ' + width + 'px',
    async ({ page }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      await login(page);
      expect(
        (await page.request.post('/api/appointments', { data: bookingFor(fixture) })).status(),
      ).toBe(201);
      await page.reload();
      const link = page
        .getByRole('navigation')
        .getByRole('link', { name: 'Notifications', exact: true });
      await expect(link.locator('[data-notification-count]')).toHaveText('1');
      await link.click();
      await expect(page.locator('#notification-list li')).toHaveCount(1);
      await expect(page.locator('#metric-unread')).toHaveText('1');
      await page.getByRole('button', { name: 'Mark as read', exact: true }).click();
      await expect(page.locator('#metric-unread')).toHaveText('0');
      await page.getByRole('button', { name: 'Archive', exact: true }).click();
      await expect(page.locator('#notification-list li')).toHaveCount(0);
      await page.getByRole('button', { name: 'Archived', exact: true }).click();
      await expect(page.locator('#notification-list li')).toHaveCount(1);
      await page.locator('#appointmentAlerts').uncheck();
      await expect(page.locator('#save-status')).toHaveText('Settings saved.');
      await page.reload();
      await expect(page.locator('#queueAlerts')).toBeChecked();
      await expect(page.locator('#appointmentAlerts')).not.toBeChecked();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({ path: info.outputPath('notifications.png'), fullPage: true });
    },
  );
test('merged signup requires login and cannot self-assign admin', async ({ page }) => {
  const email = 'merged-' + randomUUID() + '@example.test';
  const response = await page.request.post('/api/auth/register', {
    data: {
      fullName: 'Merged Patient',
      email,
      phone: String(randomInt(90000000, 100000000)),
      password: PASSWORD,
      confirmPassword: PASSWORD,
      agreeTerms: true,
      role: 'ADMIN',
    },
  });
  expect(response.status()).toBe(201);
  const created = await response.json();
  fixture.users.push({ id: created.user.id });
  expect(created.user.role).toBe('PATIENT');
  expect(created.token).toBeUndefined();
  expect((await page.request.get('/api/auth/me')).status()).toBe(401);
  await page.goto('/login.html?registered=1');
  await page.getByLabel('Email or Phone Number').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/patient-dashboard.html$/);
  expect((await page.request.get('/api/admin/appointments')).status()).toBe(403);
});
