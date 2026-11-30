const { test, expect } = require('@playwright/test');
const { PASSWORD } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');
const db = createBrowserDbFixtures();
let fixture;
test.beforeEach(async () => {
  fixture = await db.createFixture();
});
test.afterEach(() => db.removeFixture(fixture));
test.afterAll(() => db.pool.end());
for (const role of ['PATIENT', 'ADMIN'])
  for (const width of [1440, 375])
    test(
      role + ' navigation and workspace remain consistent across pages at ' + width + 'px',
      async ({ page }, info) => {
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.setViewportSize({ width, height: 1000 });
        const user = fixture.users[role === 'PATIENT' ? 0 : 2];
        await page.goto('/login.html');
        await page.getByLabel('Email or Phone Number').fill(user.email);
        await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
        await page.getByRole('button', { name: 'Login', exact: true }).click();
        await expect(page).toHaveURL(
          role === 'PATIENT' ? /patient-dashboard.html$/ : /dashboard.html$/,
        );
        const pages =
          role === 'PATIENT'
            ? [
                'patient-dashboard.html',
                'profile.html',
                'booking.html',
                'my-appointments.html',
                'my-queue.html',
                'queue-check-in.html',
                'notifications.html',
              ]
            : [
                'dashboard.html',
                'admin-dashboard.html',
                'admin-dashboard.html?view=appointments',
                'admin-dashboard.html?view=check-in',
                'admin-queue.html',
                'admin-services.html',
                'admin-doctors.html',
                'admin-schedules.html',
              ];
        let original;
        for (const url of pages) {
          await page.goto('/' + url);
          const nav = page.getByRole('navigation', {
            name: role === 'PATIENT' ? 'Patient navigation' : 'Admin navigation',
          });
          await expect(nav).toBeVisible();
          await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
          const signature = await nav.locator('a').evaluateAll((nodes) =>
            nodes.map((a) => ({
              name: a.getAttribute('aria-label'),
              href: a.getAttribute('href'),
              icon: a.querySelector('use').getAttribute('href'),
              direction: getComputedStyle(a).flexDirection,
            })),
          );
          if (original) expect(signature).toEqual(original);
          else original = signature;
          await expect(page.locator('.portal-brand img')).toHaveAttribute(
            'src',
            '/icons/qnext-brand.svg',
          );
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          if (url === (role === 'PATIENT' ? 'booking.html' : 'admin-services.html'))
            await page.screenshot({
              path: info.outputPath('shared-workspace.png'),
              fullPage: true,
            });
        }
        if (width === 375) {
          const menu = page.getByRole('button', { name: 'Menu', exact: true });
          await menu.click();
          await expect(page.locator('#portalNavigation')).not.toBeVisible();
          await menu.focus();
          await page.keyboard.press('Enter');
          await expect(page.locator('#portalNavigation')).toBeVisible();
        }
        expect(errors).toEqual([]);
        await page.getByRole('button', { name: 'Logout', exact: true }).click();
        await expect(page).toHaveURL(/login.html\?loggedOut=1$/);
      },
    );
