const { test, expect } = require('@playwright/test');
const { DATE, PASSWORD } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');
const { pool, createFixture, removeFixture } = createBrowserDbFixtures();
let fixture;
test.beforeEach(async () => {
  fixture = await createFixture();
});
test.afterEach(async () => {
  await removeFixture(fixture);
});
test.afterAll(() => pool.end());
async function login(page, index = 0) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[index].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(index === 2 ? /\/dashboard\.html$/ : /patient-dashboard\.html$/);
}
test('imminent appointment has no patient change actions', async ({ page }) => {
  await pool.query(
    `INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time,duration_minutes)
 SELECT $1,$2,$3,(moment AT TIME ZONE 'Asia/Singapore')::date,(moment AT TIME ZONE 'Asia/Singapore')::time,30 FROM(SELECT clock_timestamp()+INTERVAL '30 minutes' AS moment)value`,
    [fixture.users[0].id, fixture.service, fixture.doctors[0]],
  );
  await login(page);
  await page.goto('/my-appointments.html');
  await expect(page.locator('#appointmentsBody tr')).toHaveCount(1);
  await openDetails(page);
  await expect(page.getByRole('button', { name: 'Reschedule', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel Appointment', exact: true })).toHaveCount(
    0,
  );
});
test('admin schedule form limits hours to 08:00–20:00 and accepts the exact boundaries', async ({
  page,
}) => {
  await login(page, 2);
  await page.goto('/admin-schedules.html');
  await page.getByRole('button', { name: 'Add Schedule', exact: true }).click();
  const start = page.getByLabel('Start Time', { exact: true }),
    end = page.getByLabel('End Time', { exact: true });
  await expect(start).toHaveAttribute('min', '08:00');
  await expect(end).toHaveAttribute('max', '20:00');
  await page.getByLabel('Select Doctor', { exact: true }).selectOption(String(fixture.doctors[0]));
  await page.getByLabel('Working Date', { exact: true }).fill(DATE);
  await start.fill('07:45');
  await end.fill('20:00');
  let writes = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('doctor-schedules')) writes++;
  });
  await page.getByRole('dialog').getByRole('button', { name: 'Add Schedule', exact: true }).click();
  expect(await start.evaluate((input) => input.validity.rangeUnderflow)).toBe(true);
  expect(writes).toBe(0);
  await pool.query('DELETE FROM doctor_schedules WHERE doctor_id=$1', [fixture.doctors[0]]);
  await start.fill('08:00');
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/api/admin/doctor-schedules') && r.request().method() === 'POST',
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Add Schedule', exact: true }).click();
  expect((await response).status()).toBe(201);
});

test('the one-hour change deadline is inclusive in the patient interface', async ({ page }) => {
  const record = (
    await pool.query(
      'INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time,duration_minutes) VALUES($1,$2,$3,$4,$5,30) RETURNING starts_at',
      [fixture.users[0].id, fixture.service, fixture.doctors[0], DATE, '14:00'],
    )
  ).rows[0];
  const deadline = new Date(record.starts_at).getTime() - 3600000;
  await page.clock.setFixedTime(new Date(deadline));
  await login(page);
  await page.goto('/my-appointments.html');
  await openDetails(page);
  await expect(page.getByRole('button', { name: 'Reschedule', exact: true })).toBeVisible();
  await page.clock.setFixedTime(new Date(deadline + 1));
  await page.reload();
  await openDetails(page);
  await expect(page.getByRole('button', { name: 'Reschedule', exact: true })).toHaveCount(0);
});

async function openDetails(page) {
  if (!(await page.locator('#appointmentDetailsDialog').isVisible()))
    await page.getByRole('button', { name: 'View', exact: true }).first().click();
}
