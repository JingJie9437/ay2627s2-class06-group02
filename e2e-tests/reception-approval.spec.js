const { test, expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { issueQueueTicket } = require('../src/models/Queue.model');

test('reception approves the patient’s existing ticket and sees it in Queue Management', async ({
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
    await appointment
      .getByRole('button', { name: /^(Approve ticket for|Check in) Demo Patient$/ })
      .click();
    await expect(page.getByRole('status')).toContainText(label + ' approved');
    await openNavigationLink('Queue Management');
    await page.getByRole('combobox', { name: 'Service' }).selectOption({ label: service });
    const queued = page.getByRole('row').filter({ hasText: service });
    await expect(queued).toHaveCount(1);
    await expect(queued).toContainText('Demo Patient');
    await expect(queued.getByRole('cell', { name: label, exact: true })).toBeVisible();
    await expect(queued).toContainText('WAITING');
    const column = page
      .locator('.service-column')
      .filter({ has: page.getByRole('heading', { name: service, exact: true }) });
    const history = column.locator('details');
    const toggle = history.locator('summary');
    await toggle.focus();
    await toggle.press('Enter');
    await expect(history).toContainText('No visits completed for this service today.');
    await expect(history.locator('.history-empty')).toBeVisible();
    await column.getByRole('button', { name: 'Call next' }).click();
    await expect(page.getByRole('status')).toContainText(label + ' called');
    await expect(column.locator('.serving-card')).toContainText(label);
    await column.getByRole('button', { name: 'Complete current visit' }).click();
    await expect(page.getByRole('status')).toContainText(label + ' completed');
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
