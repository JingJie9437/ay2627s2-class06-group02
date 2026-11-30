const { test, expect } = require('@playwright/test');
const { randomInt, randomUUID } = require('node:crypto');
const { issueQueueTicket } = require('../src/models/Queue.model');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');
const { PASSWORD } = require('../__tests__/helpers/qnext.fixtures');

test('an open queue picks up a check-in from another tab and serves the original ticket', async ({
  page,
  baseURL,
}) => {
  expect(baseURL, 'A verified rehearsal browser URL is required').toBeTruthy();
  const { pool: db, createFixture, closeFixture } = createBrowserDbFixtures();
  const fixture = await createFixture();
  const service = 'Reception test ' + randomUUID();
  const client = await db.connect();
  const serviceId = fixture.service;
  const [doctorId] = fixture.doctors;
  let appointmentId;
  try {
    await client.query('BEGIN');
    await client.query('UPDATE services SET name = $1 WHERE service_id = $2', [service, serviceId]);
    const booking = await client.query(
      `INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time,duration_minutes)
       VALUES ($1,$2,$3,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date,'09:00',30)
       RETURNING appointment_id`,
      [fixture.users[0].id, serviceId, doctorId],
    );
    appointmentId = booking.rows[0].appointment_id;
    const ticket = await issueQueueTicket(client, {
      appointment_id: appointmentId,
      service_id: serviceId,
    });
    await client.query('COMMIT');
    const label = 'Q-' + String(ticket.queue_number).padStart(3, '0');

    const login = await page.request.post('/api/auth/login', {
      data: { identifier: fixture.users[2].email, password: PASSWORD },
    });
    expect(login.ok()).toBeTruthy();
    await page.goto('/admin-dashboard.html');
    const nav = page.getByRole('navigation', { name: 'Admin navigation' });
    async function openNavigationLink(name) {
      if (!(await nav.isVisible())) await page.getByRole('button', { name: 'Menu' }).click();
      await nav.getByRole('link', { name }).click();
    }
    await openNavigationLink('Patient Check-In');
    await expect(page.getByRole('heading', { name: 'Patient Check-In' })).toBeVisible();
    const appointment = page.getByRole('row').filter({ hasText: service });
    await expect(appointment.getByRole('cell', { name: label, exact: true })).toBeVisible();
    const queue = await page.context().newPage();
    await queue.goto('/admin-queue.html');
    const serviceFilter = queue.getByRole('combobox', { name: 'Service' });
    await serviceFilter.selectOption({ label: service });
    const column = queue
      .locator('.service-column')
      .filter({ has: queue.getByRole('heading', { name: service, exact: true }) });
    const waitingCount = column.locator('[data-field="count"]');
    await expect(waitingCount).toHaveText('0');
    const history = column.locator('details');
    const toggle = history.locator('summary');
    await toggle.press('Enter');
    await expect(history.locator('.history-empty')).toBeVisible();
    await page.bringToFront();
    await appointment
      .getByRole('button', { name: /^(Approve ticket for|Check in) Day Five Patient$/ })
      .click();
    await expect(page.getByRole('status')).toContainText(label + ' approved');
    await expect(waitingCount).toHaveText('1', { timeout: 12000 });
    await expect(serviceFilter).toHaveValue(String(serviceId));
    await expect(toggle).toBeFocused();
    await expect(history.locator('.history-empty')).toBeVisible();
    const queued = column.getByRole('row').filter({ hasText: service });
    await expect(queued).toHaveCount(1);
    await expect(queued).toContainText('Day Five Patient');
    await expect(queued.getByRole('cell', { name: label, exact: true })).toBeVisible();
    await expect(queued).toContainText('WAITING');
    await expect(column.getByRole('button', { name: 'Call next' })).toBeDisabled();
    await column.getByLabel('Consultation room').selectOption('2');
    const callResponse = queue.waitForResponse(
      (response) => response.url().endsWith('/api/admin/queue/call-next') && response.ok(),
    );
    await column.getByRole('button', { name: 'Call next' }).click();
    expect((await (await callResponse).json()).ticket.ticket_id).toBe(ticket.ticket_id);
    await expect(queue.getByRole('status')).toContainText(label + ' called');
    await expect(column.locator('.serving-card')).toContainText(label);
    await column.getByRole('button', { name: 'Complete current visit' }).click();
    await expect(queue.getByRole('status')).toContainText(label + ' completed');
    await expect(history.locator('.history-count')).toHaveText('1');
    await expect(history.locator('.history-empty')).toBeHidden();
    await expect(history.locator('li')).toBeVisible();
    await toggle.press('Space');
    await expect(history.locator('li')).toBeHidden();
    await toggle.press('Enter');
    await expect(column.locator('details li')).toContainText(label);
    await expect(column.getByRole('button', { name: 'Call next' })).toBeDisabled();
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await closeFixture(fixture);
  }
});

test('a newly registered patient keeps their booking ticket through reception and completion', async ({
  browser,
  page: adminPage,
  baseURL,
}) => {
  expect(baseURL, 'A verified rehearsal browser URL is required').toBeTruthy();
  const { pool: db, createFixture, closeFixture } = createBrowserDbFixtures();
  const patientContext = await browser.newContext({ baseURL });
  let fixture;
  try {
    fixture = await createFixture();
    const serviceId = fixture.service;
    const [doctorId] = fixture.doctors;
    const {
      rows: [service],
    } = await db.query('SELECT name FROM services WHERE service_id = $1', [serviceId]);
    const {
      rows: [schedule],
    } = await db.query(
      `INSERT INTO doctor_schedules (doctor_id, date, start_time, end_time)
       VALUES ($1, (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date, '08:00', '18:00')
       RETURNING date::text`,
      [doctorId],
    );
    const patientPage = await patientContext.newPage();
    const patient = patientPage.request;
    const email = `release-flow-${randomUUID()}@example.test`;
    await patientPage.goto('/signup.html');
    await patientPage.locator('#fullName').fill('Day Five Patient');
    await patientPage.locator('#email').fill(email);
    await patientPage.locator('#phone').fill(String(randomInt(80000000, 90000000)));
    await patientPage.locator('#password').fill(PASSWORD);
    await patientPage.locator('#confirmPassword').fill(PASSWORD);
    await patientPage.locator('#agreeTerms').check();
    const registration = patientPage.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/auth/register',
    );
    await patientPage.getByRole('button', { name: 'Create Account', exact: true }).click();
    const registered = await registration;
    expect(registered.status()).toBe(201);
    // Signup navigates immediately. Look up the unique fixture without relying
    // on the browser retaining the previous page's response body.
    const {
      rows: [newPatient],
    } = await db.query('SELECT user_id AS id, email, role FROM users WHERE email = $1', [email]);
    expect(newPatient).toBeDefined();
    fixture.users.push(newPatient);
    expect(newPatient.role).toBe('PATIENT');
    await expect(patientPage).toHaveURL(/login\.html\?registered=1$/);

    for (const [page, user, dashboard] of [
      [patientPage, newPatient, /patient-dashboard\.html$/],
      [adminPage, fixture.users[2], /\/dashboard\.html$/],
    ]) {
      await page.goto('/login.html');
      await page.getByLabel('Email or Phone Number').fill(user.email);
      await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
      await page.getByRole('button', { name: 'Login', exact: true }).click();
      await expect(page).toHaveURL(dashboard);
    }

    const availability = await patient.get('/api/appointments/availability', {
      params: { serviceId, doctorId },
    });
    expect(availability.status()).toBe(200);
    const { dates } = await availability.json();
    const today = dates.find(({ date }) => date === schedule.date);
    // Use the latest available slot to avoid racing the clock at a quarter-hour boundary.
    const appointmentTime = today?.slots.at(-1);
    test.skip(
      !appointmentTime,
      'No same-day slot remains inside the fixture clinic hours (Singapore).',
    );

    const booking = await patient.post('/api/appointments', {
      data: { serviceId, doctorId, appointmentDate: schedule.date, appointmentTime },
    });
    expect(booking.status()).toBe(201);
    const { appointment, ticket: exposedTicket } = await booking.json();
    const { appointmentId } = appointment;
    expect(exposedTicket).toBeUndefined();
    const { rows } = await db.query(
      `SELECT ticket_id, queue_number, queue_date::text, status, checked_in_at
       FROM queue_tickets WHERE appointment_id = $1`,
      [appointmentId],
    );
    expect(rows).toHaveLength(1);
    const [reserved] = rows;
    expect(reserved).toMatchObject({
      queue_date: schedule.date,
      status: 'WAITING',
      checked_in_at: null,
    });
    const identity = { ticket_id: reserved.ticket_id, queue_number: reserved.queue_number };
    const label = 'Q-' + String(reserved.queue_number).padStart(3, '0');
    expect(await (await patient.get('/api/queue/me')).json()).toEqual({ ticket: null });
    await patientPage.goto('/my-queue.html');
    await expect(patientPage.locator('#ticketStatus')).toHaveText('Awaiting check-in');
    await expect(patientPage.locator('#ticketNumber')).not.toContainText(label);

    async function seePatientTicket(status, displayStatus) {
      const response = await patient.get('/api/queue/me');
      expect(response.status()).toBe(200);
      expect((await response.json()).ticket).toMatchObject({
        ticketId: reserved.ticket_id,
        queueNumber: reserved.queue_number,
        appointmentId,
        status,
      });
      await patientPage.reload();
      await expect(patientPage.locator('#ticketNumber')).toHaveText(label);
      await expect(patientPage.locator('#ticketStatus')).toHaveText(displayStatus);
    }

    async function performReceptionAction(apiPath, action, status) {
      const pending = adminPage.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === apiPath && response.request().method() === 'POST',
      );
      await action.click();
      const response = await pending;
      expect(response.status()).toBe(200);
      expect((await response.json()).ticket).toMatchObject({ ...identity, status });
    }

    await adminPage.goto('/admin-dashboard.html?view=check-in');
    const row = adminPage.getByRole('row').filter({ hasText: service.name });
    await performReceptionAction(
      `/api/admin/appointments/${appointmentId}/check-in`,
      row.getByRole('button', { name: /^(Approve ticket for|Check in) Day Five Patient$/ }),
      'WAITING',
    );
    await seePatientTicket('WAITING', 'Waiting');

    await adminPage.goto('/admin-queue.html');
    await adminPage.getByRole('combobox', { name: 'Service' }).selectOption(String(serviceId));
    const column = adminPage.locator('.service-column').filter({
      has: adminPage.getByRole('heading', { name: service.name, exact: true }),
    });
    await expect(patientPage.locator('#messageText')).not.toContainText('Room ');
    await column.getByLabel('Consultation room').selectOption('3');
    await performReceptionAction(
      '/api/admin/queue/call-next',
      column.getByRole('button', { name: 'Call next' }),
      'CALLED',
    );
    await seePatientTicket('CALLED', 'Currently Called');
    await expect(column.locator('.serving-card')).toContainText('Room 3');
    await expect(patientPage.locator('#ticketRoom')).toHaveText('Room 3');
    await expect(patientPage.locator('#messageText')).toContainText('Please proceed to Room 3.');
    const inbox = await (await patient.get('/api/notifications')).json();
    expect(inbox.notifications.find((n) => n.type === 'queue.called').message).toContain('Room 3');
    await performReceptionAction(
      `/api/admin/queue/${reserved.ticket_id}/complete`,
      column.getByRole('button', { name: 'Complete current visit' }),
      'COMPLETED',
    );
    await seePatientTicket('COMPLETED', 'Complete');
    await expect(patientPage.locator('#ticketRoom')).toBeHidden();
    await expect(patientPage.locator('#messageText')).not.toContainText('Room 3');
    await expect(column.getByLabel('Consultation room').locator('option[value="3"]')).toHaveCount(
      1,
    );
  } finally {
    try {
      await patientContext.close();
    } finally {
      await closeFixture(fixture);
    }
  }
});
