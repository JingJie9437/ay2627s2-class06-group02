const { test, expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { issueQueueTicket } = require('../src/models/Queue.model');

test('an open queue picks up a check-in from another tab and serves the original ticket', async ({
  page,
  baseURL,
}) => {
  const origin = baseURL || 'http://127.0.0.1:3000';
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const service = 'Reception test ' + randomUUID();
  const client = await db.connect();
  let serviceId;
  let doctorId;
  let appointmentId;
  try {
    await client.query('BEGIN');
    const serviceResult = await client.query(
      'INSERT INTO services(name,duration_minutes) VALUES($1,15) RETURNING service_id',
      [service],
    );
    serviceId = serviceResult.rows[0].service_id;
    const doctor = await client.query(
      "INSERT INTO doctors(name,specialisation) VALUES('Test Doctor','General') RETURNING doctor_id",
    );
    doctorId = doctor.rows[0].doctor_id;
    const booking = await client.query(
      `INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time)
       SELECT user_id,$1,$2,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date,'09:00'
       FROM users WHERE email='patient@qnext.sg' RETURNING appointment_id`,
      [serviceId, doctorId],
    );
    appointmentId = booking.rows[0].appointment_id;
    const ticket = await issueQueueTicket(client, {
      appointment_id: appointmentId,
      service_id: serviceId,
    });
    await client.query('COMMIT');
    const label = 'Q-' + String(ticket.queue_number).padStart(3, '0');

    const login = await page.request.post(origin + '/api/auth/login', {
      data: { identifier: 'admin@qnext.sg', password: process.env.ADMIN_PASSWORD || 'Admin12345' },
    });
    expect(login.ok()).toBeTruthy();
    await page.goto(origin + '/admin-dashboard.html');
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
    await queue.goto(origin + '/admin-queue.html');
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
      .getByRole('button', { name: /^(Approve ticket for|Check in) Demo Patient$/ })
      .click();
    await expect(page.getByRole('status')).toContainText(label + ' approved');
    await expect(waitingCount).toHaveText('1', { timeout: 12000 });
    await expect(serviceFilter).toHaveValue(String(serviceId));
    await expect(toggle).toBeFocused();
    await expect(history.locator('.history-empty')).toBeVisible();
    const queued = column.getByRole('row').filter({ hasText: service });
    await expect(queued).toHaveCount(1);
    await expect(queued).toContainText('Demo Patient');
    await expect(queued.getByRole('cell', { name: label, exact: true })).toBeVisible();
    await expect(queued).toContainText('WAITING');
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
    try {
      await client.query('DELETE FROM queue_tickets WHERE appointment_id=$1', [appointmentId]);
      await client.query('DELETE FROM appointments WHERE appointment_id=$1', [appointmentId]);
      await client.query('DELETE FROM queue_counters WHERE service_id=$1', [serviceId]);
      await client.query('DELETE FROM services WHERE service_id=$1', [serviceId]);
      await client.query('DELETE FROM doctors WHERE doctor_id=$1', [doctorId]);
    } finally {
      client.release();
      await db.end();
    }
  }
});
