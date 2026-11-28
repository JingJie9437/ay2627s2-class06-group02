const { test, expect } = require('@playwright/test');
const { DATE, PASSWORD, bookingFor } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');

const { pool, createFixture, resetFixture, closeFixture } = createBrowserDbFixtures();

let fixture;
let extra = [];
test.beforeAll(async () => {
  fixture = await createFixture();
});
test.beforeEach(() => resetFixture(fixture));
test.afterEach(async () => {
  await pool.query('DELETE FROM appointments WHERE user_id=ANY($1::int[])', [
    fixture.users.map((user) => user.id),
  ]);
  await pool.query('DELETE FROM doctor_schedules WHERE doctor_id=ANY($1::int[])', [extra]);
  await pool.query('DELETE FROM doctor_services WHERE doctor_id=ANY($1::int[])', [extra]);
  await pool.query('DELETE FROM doctors WHERE doctor_id=ANY($1::int[])', [extra]);
  extra = [];
});
test.afterAll(() => closeFixture(fixture));
async function adminLogin(page) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[2].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\.html$/);
}

test('delete requires confirmation, removes an unused doctor, and clears the edit form', async ({
  page,
}, testInfo) => {
  await adminLogin(page);
  const name = `Dr Delete UI ${fixture.service}`;
  const created = await page.request.post('/api/admin/doctors', {
    data: { name, specialisation: 'General Practice', gender: 'Female' },
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).doctor_id;
  extra.push(id);
  expect(
    (
      await page.request.post(`/api/admin/doctors/${id}/services`, {
        data: { service_id: fixture.service },
      })
    ).status(),
  ).toBe(201);
  expect(
    (
      await page.request.post('/api/admin/doctor-schedules', {
        data: { doctor_id: id, date: DATE, start_time: '09:00', end_time: '18:00' },
      })
    ).status(),
  ).toBe(201);
  await page.goto('/admin-doctors.html');
  await page.getByRole('searchbox', { name: 'Search doctors' }).fill(name);
  const row = page.locator('#doctorsTable tr').filter({ hasText: name });
  await expect(row).toBeVisible();
  page.once('dialog', (dialog) => dialog.dismiss());
  await row.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  page.on('dialog', (dialog) => dialog.accept());
  const response = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === `/api/admin/doctors/${id}` && r.request().method() === 'DELETE',
  );
  await row.getByRole('button', { name: 'Delete', exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: 'Add Doctor', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Add Doctor', exact: true })).toBeVisible();
  await expect(page.getByLabel('Doctor Name', { exact: true })).toHaveValue('');
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Assign Service', exact: true }).click();
  await expect(page.locator('#assignedDoctor option').nth(1)).toBeAttached();
  await expect(page.locator(`#assignedDoctor option[value="${id}"]`)).toHaveCount(0);
  expect((await page.request.get(`/api/doctors?serviceId=${fixture.service}`)).status()).toBe(200);
  await page.screenshot({ path: testInfo.outputPath('doctor-deleted.png'), fullPage: true });
});

test('doctors with bookings or cancelled history remain protected', async ({
  page,
  playwright,
  baseURL,
}) => {
  await adminLogin(page);
  const patient = await playwright.request.newContext({ baseURL });
  try {
    expect(
      (
        await patient.post('/api/auth/login', {
          data: { identifier: fixture.users[0].email, password: PASSWORD },
        })
      ).status(),
    ).toBe(200);
    const booked = await patient.post('/api/appointments', { data: bookingFor(fixture) });
    expect(booked.status()).toBe(201);
    const appointment = (await booked.json()).appointment;
    const doctor = (await (await page.request.get('/api/admin/doctors')).json()).find(
      (d) => d.doctor_id === fixture.doctors[0],
    );
    await page.goto('/admin-doctors.html');
    await page.getByRole('searchbox', { name: 'Search doctors' }).fill(doctor.name);
    const row = page.locator('#doctorsTable tr').filter({ hasText: doctor.name });
    const messages = [];
    page.on('dialog', async (dialog) => {
      messages.push(dialog.message());
      await dialog.accept();
    });
    for (const cancelled of [false, true]) {
      if (cancelled)
        expect(
          (await patient.post(`/api/appointments/${appointment.appointmentId}/cancel`)).status(),
        ).toBe(200);
      const response = page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === `/api/admin/doctors/${doctor.doctor_id}` &&
          r.request().method() === 'DELETE',
      );
      await row.getByRole('button', { name: 'Delete', exact: true }).click();
      expect((await response).status()).toBe(409);
      await expect(row.getByRole('button', { name: 'Delete', exact: true })).toBeEnabled();
      await expect(row).toBeVisible();
    }
    expect(
      messages.some(
        (message) => message.includes('appointment history') && message.includes('Deactivate'),
      ),
    ).toBe(true);
  } finally {
    await patient.dispose();
  }
});
