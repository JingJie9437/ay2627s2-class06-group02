const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { PGlite } = require('@electric-sql/pglite');
const { chromium, expect } = require('@playwright/test');
const bcrypt = require('bcryptjs');

async function main() {
  const db = new PGlite();
  let server, browser;
  try {
    await db.exec(fs.readFileSync(path.join(__dirname, '../schema.sql'), 'utf8'));
    const hash = await bcrypt.hash('FixturePass123', 4);
    await db.query(
      `INSERT INTO users(full_name,email,password_hash,role) VALUES
      ('Alex Tan','alex@example.test',$1,'PATIENT'),
      ('Clinic Admin','admin@example.test',$1,'ADMIN'),
      ('Sam Lee','sam@example.test',$1,'PATIENT')`,
      [hash],
    );
    await db.exec(`INSERT INTO services(service_id,name,duration_minutes) VALUES
      (1,'Consultation',15),(2,'Screening',20);
      INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time) VALUES
      (1,1,7,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date,'09:00'),
      (3,1,7,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date,'09:30'),
      (1,2,8,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date,'10:00')`);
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
    process.env.JWT_SECRET = 'admin-ui-disposable-fixture-only';
    server = require('../src/app').listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const login = async (target, email) => {
      await target.goto(`${base}/login.html`);
      await target.getByLabel('Email or Phone Number', { exact: true }).fill(email);
      await target.getByLabel('Password', { exact: true }).fill('FixturePass123');
      await target.getByRole('button', { name: 'Login', exact: true }).click();
    };
    await login(page, 'admin@example.test');
    await expect(page).toHaveURL(`${base}/admin-dashboard.html`);
    await expect(page.locator('#totalCount')).toHaveText('3');
    await expect(page.locator('#appointments tr')).toHaveCount(3);
    await page.getByRole('button', { name: 'View QN-000002', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('Sam Lee');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByLabel('Find a patient', { exact: true }).fill('sam');
    await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
    await expect(page.locator('#appointments tr')).toHaveCount(1);
    await page.getByRole('button', { name: 'Check in Sam Lee', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Check-in saved: Q-001');
    await expect(page.locator('#checkedInCount')).toHaveText('1');
    await expect(page.locator('#waitingCount')).toHaveText('1');
    const token = await page.evaluate(() => localStorage.getItem('qnextToken'));
    const repeated = await page.request.post(`${base}/api/admin/appointments/2/check-in`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(repeated.status(), 200);
    await page.getByLabel('Find a patient', { exact: true }).fill('');
    await page.getByLabel('Doctor', { exact: true }).selectOption('8');
    await page.getByLabel('Service', { exact: true }).selectOption('2');
    await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
    await expect(page.locator('#appointments tr')).toHaveCount(1);
    await expect(page.locator('#appointments')).toContainText('Screening');
    await page.getByLabel('Doctor', { exact: true }).selectOption('');
    await page.getByLabel('Service', { exact: true }).selectOption('');
    await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
    await expect(page.locator('#appointments tr')).toHaveCount(3);
    await page.screenshot({
      path: path.join(__dirname, '../test-results/admin-dashboard-desktop.png'),
      fullPage: true,
    });
    await page.getByRole('link', { name: 'Queue console', exact: true }).click();
    await page.getByLabel('Service', { exact: true }).selectOption('1');
    await expect(page.locator('#queueRows tr')).toHaveCount(1);
    await page.getByRole('button', { name: 'Call next', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Q-001 called');
    await expect(page.locator('#currentTicket')).toHaveText('Q-001');
    await expect(page.getByRole('button', { name: 'Call next', exact: true })).toBeDisabled();
    const patientContext = await browser.newContext();
    const patient = await patientContext.newPage();
    patient.on('pageerror', (error) => errors.push(error.message));
    await login(patient, 'sam@example.test');
    await patient.getByRole('link', { name: 'View my queue', exact: true }).click();
    await expect(patient.locator('#ticketNumber')).toHaveText('Q-001');
    await expect(patient.locator('#ticketStatus')).toHaveText('Called');
    await page.screenshot({
      path: path.join(__dirname, '../test-results/admin-queue-desktop.png'),
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Complete current visit', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Q-001 completed');
    await patient.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(patient.locator('#ticketStatus')).toHaveText('Completed');
    assert.equal(
      (await db.query('SELECT status FROM appointments WHERE appointment_id=2')).rows[0].status,
      'COMPLETED',
    );
    assert.equal(
      (await db.query('SELECT count(*)::int AS n FROM clinic_operation_events')).rows[0].n,
      1,
    );
    await page.getByLabel('Service', { exact: true }).selectOption('2');
    await expect(page.locator('#empty')).toHaveText('No tickets for this service today.');
    await expect(page.getByRole('button', { name: 'Call next', exact: true })).toBeDisabled();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await expect(page.getByRole('link', { name: 'Dashboard & search', exact: true })).toBeVisible();
    await page.screenshot({
      path: path.join(__dirname, '../test-results/admin-queue-mobile.png'),
      fullPage: true,
    });
    await page.getByRole('link', { name: 'Dashboard & search', exact: true }).click();
    await expect(page.locator('#completedCount')).toHaveText('1');
    await db.query('UPDATE users SET full_name=$1 WHERE user_id=1', [
      '<img src=x onerror=alert(1)>',
    ]);
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.locator('#appointments')).toContainText('<img src=x onerror=alert(1)>');
    assert.equal(await page.locator('#appointments img').count(), 0);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await page.screenshot({
      path: path.join(__dirname, '../test-results/admin-dashboard-mobile.png'),
      fullPage: true,
    });
    // A patient opening the Admin page sees neither records nor KPIs.
    await patient.goto(`${base}/admin-dashboard.html`);
    await expect(patient.getByRole('status')).toHaveText('Admin access is required.');
    await expect(patient.locator('#protectedContent')).toBeHidden();
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('logged out');
    assert.deepEqual(errors, []);
    console.log(
      'PASS admin UI: actual admin login, live KPIs, search/filters/details, idempotent check-in, service call/complete, separate patient status updates, event handoff, empty queue, mobile, XSS-safe text, access denial and logout',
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
