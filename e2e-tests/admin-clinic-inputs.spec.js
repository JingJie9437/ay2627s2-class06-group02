const { test, expect } = require('@playwright/test');
const { PASSWORD } = require('../__tests__/helpers/qnext.fixtures');
const { createBrowserDbFixtures } = require('./helpers/browser-db.fixtures');

const { pool, createFixture, closeFixture } = createBrowserDbFixtures();

let fixture;
let doctorIds = [];
let serviceIds = [];
test.beforeAll(async () => {
  fixture = await createFixture();
});
test.afterEach(async () => {
  await pool.query(
    'DELETE FROM doctor_services WHERE doctor_id=ANY($1::int[]) OR service_id=ANY($2::int[])',
    [doctorIds, serviceIds],
  );
  await pool.query('DELETE FROM doctors WHERE doctor_id=ANY($1::int[])', [doctorIds]);
  await pool.query('DELETE FROM services WHERE service_id=ANY($1::int[])', [serviceIds]);
  doctorIds = [];
  serviceIds = [];
});
test.afterAll(() => closeFixture(fixture));
async function login(page, index = 2) {
  await page.goto('/login.html');
  await page.getByLabel('Email or Phone Number').fill(fixture.users[index].email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(index === 2 ? /\/dashboard\.html$/ : /patient-dashboard\.html$/);
}

for (const gender of ['Male', 'Female']) {
  test(`admin adds ${gender} doctor and patients see the saved gender`, async ({
    page,
    browser,
    baseURL,
  }, testInfo) => {
    await login(page);
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto('/admin-doctors.html');
    const name = `Dr ${gender} Form ${fixture.service}`;
    await page.getByRole('button', { name: 'Add Doctor', exact: true }).click();
    const doctorForm = page.getByRole('dialog');
    await page.getByLabel('Doctor Name', { exact: true }).fill(name);
    await page.getByLabel('Specialisation', { exact: true }).fill('General Practice');
    let doctorSubmissions = 0;
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/admin/doctors' && request.method() === 'POST')
        doctorSubmissions++;
    });
    await expect(page.getByLabel('Gender', { exact: true })).toHaveAttribute('required', '');
    await doctorForm.getByRole('button', { name: 'Add Doctor', exact: true }).click();
    expect(
      await page
        .getByLabel('Gender', { exact: true })
        .evaluate((select) => select.validity.valueMissing),
    ).toBe(true);
    expect(doctorSubmissions).toBe(0);
    await page.getByLabel('Gender', { exact: true }).selectOption(gender);
    const createResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/admin/doctors' &&
        response.request().method() === 'POST',
    );
    await doctorForm.getByRole('button', { name: 'Add Doctor', exact: true }).click();
    const created = await createResponse;
    expect(created.status()).toBe(201);
    const doctor = await created.json();
    doctorIds.push(doctor.doctor_id);
    await page.getByRole('searchbox', { name: 'Search doctors' }).fill(name);
    const row = page.locator('#doctorsTable tr').filter({ hasText: name });
    await expect(row).toContainText(gender);
    await row.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByLabel('Gender', { exact: true })).toHaveValue(gender);
    await doctorForm.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Assign Service', exact: true }).click();
    const assignmentForm = page.getByRole('dialog');
    await page.getByLabel('Select Doctor', { exact: true }).selectOption(String(doctor.doctor_id));
    await page.getByLabel('Select Service', { exact: true }).selectOption(String(fixture.service));
    const assignmentResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/admin/doctors/${doctor.doctor_id}/services` &&
        response.request().method() === 'POST',
    );
    await assignmentForm.getByRole('button', { name: 'Assign Service', exact: true }).click();
    expect((await assignmentResponse).status()).toBe(201);
    await expect(row.locator('.chip')).toHaveText(/.+/);
    await page.screenshot({
      path: testInfo.outputPath(`admin-doctor-${gender.toLowerCase()}.png`),
      fullPage: true,
    });
    const patientContext = await browser.newContext({ baseURL });
    try {
      const patient = await patientContext.newPage();
      await login(patient, 0);
      await patient.goto('/booking.html');
      await patient.locator(`#serviceCards .choice-card[data-id="${fixture.service}"]`).click();
      const card = patient.getByRole('button', { name, exact: true });
      await expect(card.locator('.choice-detail')).toHaveText(gender);
    } finally {
      await patientContext.close();
    }
  });
}

test('admin selects only 15-minute service blocks and the choice is retained on edit', async ({
  page,
}, testInfo) => {
  await login(page);
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/admin-services.html');
  await page.getByRole('button', { name: 'Add Service', exact: true }).click();
  const serviceForm = page.getByRole('dialog');
  const duration = page.getByLabel('Duration (minutes)', { exact: true });
  const values = await duration.locator('option').evaluateAll((nodes) =>
    nodes
      .map((node) => node.value)
      .filter(Boolean)
      .map(Number),
  );
  expect(values).toEqual([15, 30, 45, 60]);
  for (const value of values) expect(value > 0 && value % 15 === 0).toBe(true);
  expect(values).not.toContain(17);
  const name = `Service form ${fixture.service}`;
  await page.getByLabel('Service Name', { exact: true }).fill(name);
  await duration.selectOption('30');
  await page.getByLabel('Description', { exact: true }).fill('Two 15-minute blocks.');
  const createResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/admin/services' &&
      response.request().method() === 'POST',
  );
  await serviceForm.getByRole('button', { name: 'Add Service', exact: true }).click();
  const created = await createResponse;
  expect(created.status()).toBe(201);
  serviceIds.push((await created.json()).service_id);
  await page.getByRole('searchbox', { name: 'Search services' }).fill(name);
  const row = page.locator('#servicesTable tr').filter({ hasText: name });
  await expect(row).toContainText('30 min');
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(duration).toHaveValue('30');
  await duration.selectOption('45');
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await expect(row).toContainText('45 min');
  await page.screenshot({
    path: testInfo.outputPath('service-duration-blocks.png'),
    fullPage: true,
  });
});
