const { test, expect } = require('@playwright/test');
const { PASSWORD } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');
const { getBookingWindow } = require('../src/validators/appointmentWindow');

test.use({ timezoneId: 'America/Los_Angeles' });
const { pool, createFixture, closeFixture } = createBrowserDbFixtures();

let fixture;
test.beforeAll(async () => {
  fixture = await createFixture();
});
test.afterAll(() => closeFixture(fixture));

test('schedule form blocks past dates on add and edit, and refreshes after Singapore midnight', async ({
  page,
}) => {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[2].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\.html$/);
  await page.goto('/admin-schedules.html');
  const today = getBookingWindow().minDate;
  await page.getByRole('button', { name: 'Add Schedule', exact: true }).click();
  const scheduleForm = page.getByRole('dialog');
  const date = page.getByLabel('Working Date', { exact: true });
  await expect(date).toHaveAttribute('min', today);
  await page.getByLabel('Select Doctor', { exact: true }).selectOption(String(fixture.doctors[0]));
  await page.getByLabel('Start Time', { exact: true }).fill('09:00');
  await page.getByLabel('End Time', { exact: true }).fill('18:00');
  let writes = 0;
  page.on('request', (request) => {
    if (
      request.url().includes('/api/admin/doctor-schedules') &&
      ['POST', 'PUT'].includes(request.method())
    )
      writes++;
  });
  await date.fill('2000-01-01');
  await scheduleForm.getByRole('button', { name: 'Add Schedule', exact: true }).click();
  expect(await date.evaluate((input) => input.validity.rangeUnderflow)).toBe(true);
  expect(writes).toBe(0);
  await date.fill(today);
  expect(await date.evaluate((input) => input.checkValidity())).toBe(true);
  const createdResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/admin/doctor-schedules') &&
      response.request().method() === 'POST',
  );
  await scheduleForm.getByRole('button', { name: 'Add Schedule', exact: true }).click();
  expect((await createdResponse).status()).toBe(201);
  const doctorName = (
    await pool.query('SELECT name FROM doctors WHERE doctor_id=$1', [fixture.doctors[0]])
  ).rows[0].name;
  await page.locator('#scheduleDoctorFilter').selectOption(String(fixture.doctors[0]));
  const row = page
    .locator('#schedulesTable tr')
    .filter({ hasText: doctorName })
    .filter({ hasText: '09:00' });
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  await date.fill('2000-01-01');
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  expect(await date.evaluate((input) => input.validity.rangeUnderflow)).toBe(true);
  expect(writes).toBe(1);
  const singaporeMidnight = new Date(`${today}T16:00:00Z`);
  await page.clock.setFixedTime(singaporeMidnight);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(date).toHaveAttribute('min', getBookingWindow(singaporeMidnight.getTime()).minDate);
});
