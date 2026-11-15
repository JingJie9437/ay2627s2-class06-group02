const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { PGlite } = require('@electric-sql/pglite');
const { chromium, expect } = require('@playwright/test');
const bcrypt = require('bcryptjs');

async function main() {
  const db = new PGlite();
  let browser;
  let server;
  try {
    await db.exec(fs.readFileSync(path.join(__dirname, '../schema.sql'), 'utf8'));
    await db.exec(`INSERT INTO users (full_name,email,password_hash,role) VALUES
      ('Alex Tan','alex@example.test','test-only','PATIENT'),
      ('Reception staff','staff@example.test','test-only','STAFF'),
      ('Sam Lee','sam@example.test','test-only','PATIENT');
      INSERT INTO appointments (user_id,service_id,doctor_id,appointment_date,appointment_time)
      VALUES (1,1,7,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date,'09:00'),
             (3,1,7,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date,'09:30'),
             (1,2,8,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date,'10:00');`);
    await db.query('UPDATE users SET password_hash=$1 WHERE user_id=2', [
      await bcrypt.hash('FixturePass123', 4),
    ]);
    const dbPath = require.resolve('../src/models/db');
    require.cache[dbPath] = {
      id: dbPath,
      filename: dbPath,
      loaded: true,
      exports: {
        query: (...args) => db.query(...args),
        connect: async () => ({ query: (...args) => db.query(...args), release() {} }),
      },
    };
    process.env.JWT_SECRET = 'local-ui-test-only-secret';
    server = require('../src/app').listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}/check-in.html`;
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(url);
    await expect(page.getByRole('status')).toContainText('Please sign in with your staff account');
    assert.equal(await page.locator('#appointments tr').count(), 0);
    // Use Ryan's actual login page and JWT instead of injecting a fabricated session.
    await page.goto(new URL('/login.html', url).href);
    await page.getByLabel('Email or Phone Number', { exact: true }).fill('staff@example.test');
    await page.getByLabel('Password', { exact: true }).fill('FixturePass123');
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    await expect(page.locator('#welcome')).toContainText('Reception staff');
    await page.getByRole('link', { name: 'Open patient check-in', exact: true }).click();
    await expect(page.locator('#appointments tr')).toHaveCount(3);
    const token = await page.evaluate(() => localStorage.getItem('qnextToken'));
    assert.ok(token);
    await page.getByRole('searchbox', { name: 'Find a patient' }).fill('sam');
    await expect(page.locator('#appointments tr')).toHaveCount(1);
    await page.getByRole('button', { name: 'Check in Sam Lee', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Doctor #7, queue #1');
    await expect(page.locator('#appointments')).toContainText('CHECKED IN');
    await expect(page.locator('#appointments')).toContainText('Ticket issued');
    await page.getByRole('searchbox').fill('nobody');
    await expect(page.locator('#empty')).toBeVisible();
    await page.getByRole('searchbox').fill('');
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('up to date');
    await expect(page.locator('#appointments tr')).toHaveCount(3);
    await page.screenshot({
      path: path.join(__dirname, '../test-results/check-in-desktop.png'),
      fullPage: true,
    });

    // Another staff member checks in appointment 1 after this page loaded.
    await page.request.post(new URL('/api/appointments/1/check-in', url).href, {
      headers: { Authorization: `Bearer ${token}` },
    });
    await page.getByRole('button', { name: 'Check in Alex Tan', exact: true }).first().click();
    await expect(page.getByRole('status')).toContainText('Only booked appointments');
    await expect(page.locator('#appointments tr').first()).toContainText('Ticket issued');
    assert.equal((await db.query('SELECT count(*)::int AS n FROM queue_tickets')).rows[0].n, 2);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('up to date');
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await page.screenshot({
      path: path.join(__dirname, '../test-results/check-in-mobile.png'),
      fullPage: true,
    });

    // Untrusted patient names must be rendered as text, not HTML.
    await db.query('UPDATE users SET full_name=$1 WHERE user_id=1', [
      '<img src=x onerror=alert(1)>',
    ]);
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.locator('#appointments')).toContainText('<img src=x onerror=alert(1)>');
    assert.equal(await page.locator('#appointments img').count(), 0);
    await page.goto(new URL('/dashboard.html', url).href);
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('logged out');
    assert.equal(await page.evaluate(() => localStorage.getItem('qnextToken')), null);
    await page.goto(url);
    await expect(page.getByRole('status')).toContainText('Please sign in with your staff account');
    assert.deepEqual(errors, []);
    console.log(
      'UI checks passed: real staff login, dashboard link, search, check-in, persisted ticket, stale conflict, mobile layout, safe text rendering and logout.',
    );
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.close();
  }
}

fs.mkdirSync(path.join(__dirname, '../test-results'), { recursive: true });
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
