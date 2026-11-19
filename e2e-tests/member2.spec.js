const { test, expect } = require('@playwright/test');
const jwt = require('jsonwebtoken');

const BASE_URL = 'http://127.0.0.1:3000';

function createTestToken() {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is missing from the test environment');
  }

  return jwt.sign(
    {
      role: 'PATIENT',
    },
    process.env.JWT_SECRET,
    {
      subject: '1',
      expiresIn: '1h',
    },
  );
}

async function establishPatientSession(page) {
  const token = createTestToken();

  await page.addInitScript((sessionToken) => {
    localStorage.setItem('qnextToken', sessionToken);
  }, token);
}

// ==========================================
// Member 2 - Patient Profile
// ==========================================

test.describe('Member 2 - Patient Profile', () => {
  test.beforeEach(async ({ page }) => {
    await establishPatientSession(page);
    await page.goto(`${BASE_URL}/profile.html`);
  });

  test('should display the patient profile page', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'My Profile' })).toBeVisible();

    await expect(page.locator('body')).toContainText('Personal Information');

    await expect(page.locator('body')).toContainText('Full Name');

    await expect(page.locator('body')).toContainText('Email Address');

    await expect(page.locator('body')).toContainText('Phone Number');
  });

  test('should display the Edit Profile button', async ({ page }) => {
    await expect(
      page.getByRole('button', {
        name: 'Edit Profile',
        exact: true,
      }),
    ).toBeVisible();
  });
});

// ==========================================
// Member 2 - Appointment Booking
// ==========================================

test.describe('Member 2 - Appointment Booking', () => {
  test.beforeEach(async ({ page }) => {
    await establishPatientSession(page);
    await page.goto(`${BASE_URL}/booking.html`);
  });

  test('should display booking services', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Book an Appointment' })).toBeVisible();

    await expect(page.getByRole('button', { name: 'General Consultation' })).toBeVisible();

    await expect(page.getByRole('button', { name: 'Health Screening' })).toBeVisible();

    await expect(page.getByRole('button', { name: 'Vaccination' })).toBeVisible();
  });

  test('should proceed to doctor selection', async ({ page }) => {
    await page
      .getByRole('button', {
        name: 'General Consultation',
      })
      .click();

    await page.getByRole('button', { name: 'Next' }).click();

    await expect(
      page.locator('#doctorSection').getByRole('heading', {
        name: 'Select a Doctor',
      }),
    ).toBeVisible();

    await expect(page.getByRole('button', { name: 'Dr. Sarah Lim' })).toBeVisible();
  });
});
