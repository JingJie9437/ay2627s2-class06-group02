// This test creates its own schema and refuses a non-local, non-test database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { chromium, expect } = require('@playwright/test');

async function main() {
  const url = new URL(process.env.ADMIN_TEST_DATABASE_URL || 'http://missing');
  assert.ok(
    ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname),
    'Explicit local test database URL required',
  );
  assert.match(
    url.pathname,
    /^\/qnext_admin_test_[a-z0-9_]+$/,
    'Use a dedicated qnext_admin_test_* database',
  );
  assert.ok(
    process.env.ADMIN_TEST_DATA_DIRECTORY,
    'Explicit disposable PostgreSQL data directory required',
  );
  const connectionString = url.href;
  const control = new Pool({ connectionString });
  let pool,
    browser,
    server,
    created = false;
  const schema = `admin_verify_${Date.now()}`;
  try {
    const directory = (await control.query('SHOW data_directory')).rows[0].data_directory;
    assert.equal(
      path.resolve(directory).toLowerCase(),
      path.resolve(process.env.ADMIN_TEST_DATA_DIRECTORY).toLowerCase(),
    );
    await control.query(`CREATE SCHEMA ${schema}`);
    created = true;
    pool = new Pool({ connectionString, max: 24, options: `-c search_path=${schema}` });
    await pool.query(fs.readFileSync(path.join(__dirname, '../schema.sql'), 'utf8'));
    const dbPath = require.resolve('../src/models/db');
    require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: pool };
    process.env.JWT_SECRET = 'postgres-admin-fixture-only';
    const app = require('../src/app');
    const hash = await bcrypt.hash('FixturePass123', 4);
    await pool.query(
      `INSERT INTO users(full_name,email,password_hash,role) VALUES
      ('Fixture Admin','admin@example.test',$1,'ADMIN'),('Fixture Patient','patient@example.test',$1,'PATIENT');
    `,
      [hash],
    );
    await pool.query(`INSERT INTO services(service_id,name,duration_minutes) VALUES(1,'Consultation',15),(2,'Screening',20);
      INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time)
      SELECT 2,1,7,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date,TIME '08:00' + n * INTERVAL '15 minutes'
      FROM generate_series(0,19) n;
      INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time)
      VALUES(2,2,8,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date,'09:00');`);
    const header = `Bearer ${jwt.sign({ sub: '1', role: 'ADMIN' }, process.env.JWT_SECRET)}`;
    const post = (url, body) =>
      request(app)
        .post(url)
        .set('Authorization', header)
        .send(body || {});
    const results = [];
    const check = async (name, fn) => {
      await fn();
      results.push(name);
      console.log(`PASS ${name}`);
    };
    await check(
      '24 concurrent admin check-in retries return one ticket and consume one number',
      async () => {
        const responses = await Promise.all(
          Array.from({ length: 24 }, () => post('/api/admin/appointments/1/check-in')),
        );
        assert.ok(responses.every((r) => r.status === 200));
        assert.equal(new Set(responses.map((r) => r.body.ticket.ticket_id)).size, 1);
        assert.equal(
          (await pool.query('SELECT next_number FROM queue_counters')).rows[0].next_number,
          2,
        );
      },
    );
    await check(
      '19 concurrent bookings use Lucas allocator with unique consecutive numbers',
      async () => {
        const responses = await Promise.all(
          Array.from({ length: 19 }, (_, n) => post(`/api/admin/appointments/${n + 2}/check-in`)),
        );
        assert.ok(responses.every((r) => r.status === 200));
        assert.deepEqual(
          (
            await pool.query('SELECT queue_number FROM queue_tickets ORDER BY queue_number')
          ).rows.map((r) => r.queue_number),
          Array.from({ length: 20 }, (_, n) => n + 1),
        );
        await post('/api/admin/appointments/21/check-in');
      },
    );
    await check(
      '20 simultaneous call-next requests call one patient and write one event',
      async () => {
        const responses = await Promise.all(
          Array.from({ length: 20 }, () => post('/api/admin/queue/call-next', { serviceId: 1 })),
        );
        assert.equal(responses.filter((r) => r.status === 200).length, 1);
        assert.equal(responses.filter((r) => r.status === 409).length, 19);
        assert.equal(
          (await pool.query("SELECT count(*)::int n FROM queue_tickets WHERE status='CALLED'"))
            .rows[0].n,
          1,
        );
        assert.equal(
          (await pool.query('SELECT count(*)::int n FROM clinic_operation_events')).rows[0].n,
          1,
        );
      },
    );
    await check(
      'different service can call independently, completion races update each visit only once',
      async () => {
        assert.equal((await post('/api/admin/queue/call-next', { serviceId: 2 })).status, 200);
        const ticket = (
          await pool.query(
            "SELECT ticket_id FROM queue_tickets WHERE service_id=1 AND status='CALLED'",
          )
        ).rows[0].ticket_id;
        const responses = await Promise.all(
          Array.from({ length: 12 }, () => post(`/api/admin/queue/${ticket}/complete`)),
        );
        assert.equal(responses.filter((r) => r.status === 200).length, 1);
        assert.equal(responses.filter((r) => r.status === 409).length, 11);
        assert.equal(
          (await pool.query('SELECT status FROM appointments WHERE appointment_id=1')).rows[0]
            .status,
          'COMPLETED',
        );
        assert.equal(
          (await pool.query('SELECT status FROM queue_tickets WHERE service_id=2')).rows[0].status,
          'CALLED',
        );
      },
    );
    await check('completion failure rolls back appointment on real PostgreSQL', async () => {
      const called = await post('/api/admin/queue/call-next', { serviceId: 1 });
      assert.equal(called.status, 200);
      await pool.query(
        "ALTER TABLE queue_tickets ADD CONSTRAINT test_rollback CHECK(status <> 'COMPLETED' OR appointment_id=1)",
      );
      try {
        assert.equal(
          (await post(`/api/admin/queue/${called.body.ticket.ticket_id}/complete`)).status,
          500,
        );
        assert.equal(
          (
            await pool.query('SELECT status FROM appointments WHERE appointment_id=$1', [
              called.body.ticket.appointment_id,
            ])
          ).rows[0].status,
          'CHECKED_IN',
        );
      } finally {
        await pool.query('ALTER TABLE queue_tickets DROP CONSTRAINT test_rollback');
      }
      assert.equal(
        (await post(`/api/admin/queue/${called.body.ticket.ticket_id}/complete`)).status,
        200,
      );
    });
    await check(
      'reviewed migration 004 is repeat-safe and preserves IDs/statuses/events',
      async () => {
        const before = (
          await pool.query('SELECT ticket_id,status FROM queue_tickets ORDER BY ticket_id')
        ).rows;
        const migration = fs.readFileSync(
          path.join(__dirname, '../migrations/004-admin-operations.sql'),
          'utf8',
        );
        await pool.query(migration);
        await pool.query(migration);
        assert.deepEqual(
          (await pool.query('SELECT ticket_id,status FROM queue_tickets ORDER BY ticket_id')).rows,
          before,
        );
        assert.equal(
          (await pool.query('SELECT count(*)::int n FROM clinic_operation_events')).rows[0].n,
          3,
        );
      },
    );
    await check(
      'real browser admin call/complete is visible in a separately logged-in patient session',
      async () => {
        // Use a single active booking for this fixture patient to make ownership explicit.
        await pool.query(
          `INSERT INTO users(full_name,email,password_hash,role) VALUES('Browser Patient','browser@example.test',$1,'PATIENT')`,
          [hash],
        );
        await pool.query(`INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time)
        VALUES(3,3,9,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date,'12:00');
        INSERT INTO services(service_id,name,duration_minutes) VALUES(3,'Browser Consultation',15)`);
        server = app.listen(0, '127.0.0.1');
        await new Promise((resolve) => server.once('listening', resolve));
        const base = `http://127.0.0.1:${server.address().port}`;
        browser = await chromium.launch({ headless: true });
        const admin = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
        const login = async (page, email) => {
          await page.goto(`${base}/login.html`);
          await page.getByLabel('Email or Phone Number', { exact: true }).fill(email);
          await page.getByLabel('Password', { exact: true }).fill('FixturePass123');
          await page.getByRole('button', { name: 'Login', exact: true }).click();
        };
        await login(admin, 'admin@example.test');
        await expect(admin.locator('#totalCount')).toHaveText('22');
        await admin.getByLabel('Find a patient', { exact: true }).fill('Browser Patient');
        await admin.getByRole('button', { name: 'Apply filters', exact: true }).click();
        await expect(admin.locator('#appointments tr')).toHaveCount(1);
        await admin.getByRole('button', { name: 'Check in Browser Patient', exact: true }).click();
        await expect(admin.getByRole('status')).toContainText('Check-in saved: Q-001');
        await admin.getByRole('link', { name: 'Queue console', exact: true }).click();
        await admin.getByLabel('Service', { exact: true }).selectOption('3');
        await admin.getByRole('button', { name: 'Call next', exact: true }).click();
        await expect(admin.getByRole('status')).toContainText('Q-001 called');
        const patient = await browser.newPage();
        await login(patient, 'browser@example.test');
        await patient.getByRole('link', { name: 'View my queue', exact: true }).click();
        await expect(patient.locator('#ticketStatus')).toHaveText('Called');
        await admin.getByRole('button', { name: 'Complete current visit', exact: true }).click();
        await expect(admin.getByRole('status')).toContainText('Q-001 completed');
        await patient.getByRole('button', { name: 'Refresh', exact: true }).click();
        await expect(patient.locator('#ticketStatus')).toHaveText('Completed');
      },
    );
    console.log(`${results.length} real PostgreSQL admin scenarios passed`);
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end();
    if (created) await control.query(`DROP SCHEMA ${schema} CASCADE`);
    await control.end();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
