const { test, expect } = require('@playwright/test');
const { DATE, PASSWORD } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');

const { pool, createFixture, closeFixture } = createBrowserDbFixtures();

let fixture;
test.beforeAll(async () => {
  fixture = await createFixture();
  await pool.query(
    "UPDATE users SET date_of_birth='2002-06-15', preferred_language='en' WHERE user_id=$1",
    [fixture.users[0].id],
  );
});
test.afterAll(() => closeFixture(fixture));

async function login(page, index = 0) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[index].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(index === 0 ? /patient-dashboard\.html$/ : /\/dashboard\.html$/);
}

for (const width of [1440, 375]) {
  test(`patient sidebar, booking and profile work at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await login(page);
    const pages = [
      ['patient-dashboard.html', 'Dashboard'],
      ['profile.html', 'My Profile'],
      ['booking.html', 'Book Appointment'],
      ['my-appointments.html', 'My Appointments'],
    ];
    for (const [url, active] of pages) {
      await page.goto('/' + url);
      const nav = page.getByRole('navigation', { name: 'Patient navigation' });
      await expect(nav.locator('a')).toHaveText([
        'Dashboard',
        'My Profile',
        'Book Appointment',
        'My Appointments',
        'My Queue',
        'Notifications',
      ]);
      await expect(nav.locator('[aria-current="page"]')).toHaveText(active);
      await expect(nav.getByRole('link', { name: 'My Queue', exact: true })).toHaveAttribute(
        'href',
        './my-queue.html',
      );
      const bell = nav.getByRole('link', { name: 'Notifications', exact: true });
      await expect(bell).toHaveAttribute('href', './notifications.html');
      await expect(bell.locator('svg')).toBeVisible();
      await expect(page.locator('#patientHeaderName')).toHaveText('Day Five Patient');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    }
    await page.goto('/profile.html');
    await expect(page.getByLabel('Date of Birth', { exact: true })).toHaveValue('2002-06-15');
    await expect(page.getByLabel('Preferred Language', { exact: true })).toHaveValue('en');
    await expect(page.getByLabel('Date of Birth', { exact: true })).toBeDisabled();
    await expect(
      page
        .locator('.profile-security')
        .getByRole('button', { name: 'Change Password', exact: true }),
    ).toBeEnabled();
    await expect(page.getByRole('textbox', { name: /password/i })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`profile-${width}.png`), fullPage: true });

    await page.goto('/booking.html');
    await page.locator(`#serviceCards [data-id="${fixture.service}"]`).click();
    await page.locator(`#doctorCards [data-id="${fixture.doctors[0]}"]`).click();
    await page.locator(`.calendar-day[data-date="${DATE}"]`).click();
    await page.getByRole('button', { name: '10:00', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Review Appointment', exact: true }),
    ).toBeEnabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`booking-${width}.png`), fullPage: true });
    expect(errors).toEqual([]);
    await page.getByRole('button', { name: 'Logout', exact: true }).click();
    await expect(page).toHaveURL(/login\.html\?loggedOut=1$/);
  });
}

test('admin sidebar has no patient notifications or patient styling', async ({ page }) => {
  await login(page, 2);
  await page.goto('/admin-doctors.html');
  await expect(page.locator('.patient-sidebar')).toHaveCount(0);
  await expect(
    page.getByRole('navigation').getByText('Notifications', { exact: true }),
  ).toHaveCount(0);
  expect(
    await page
      .locator('link[rel="stylesheet"]')
      .evaluateAll((nodes) => nodes.some((node) => node.href.endsWith('patient-portal.css'))),
  ).toBe(false);
});
