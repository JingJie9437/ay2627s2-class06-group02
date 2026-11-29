const { randomUUID } = require('crypto');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
let activePool = require('../../src/models/db');
// Playwright may reuse a worker for another spec after its previous afterAll
// closed the pool. Keep cleanup explicit while reopening for the next fixture.
const pool = new Proxy(activePool, {
  get(_target, property) {
    if (property === 'end') return () => (activePool.ended ? Promise.resolve() : activePool.end());
    if (activePool.ended) activePool = new Pool({ connectionString: process.env.DATABASE_URL });
    const value = activePool[property];
    return typeof value === 'function' ? value.bind(activePool) : value;
  },
});

const { maxDate: DATE } = require('../../src/validators/appointmentWindow').getBookingWindow();
// Fixed daytime slots use the last allowed day so checks work after clinic closing.
// Rescheduling changes the time on that same permitted day.
const NEXT_DATE = DATE;
const PASSWORD = 'QNextTest123!';

async function createFixture() {
  const prefix = `day5-${randomUUID()}`;
  const service = (
    await pool.query(
      'INSERT INTO services (name, duration_minutes) VALUES ($1, 30) RETURNING service_id',
      [prefix],
    )
  ).rows[0].service_id;
  const doctors = [];
  for (const label of ['A', 'B']) {
    const doctor = (
      await pool.query(
        'INSERT INTO doctors (name, specialisation, gender) VALUES ($1, $2, $3) RETURNING doctor_id',
        [`Dr ${prefix} ${label}`, 'General Practice', label === 'A' ? 'Female' : 'Male'],
      )
    ).rows[0].doctor_id;
    doctors.push(doctor);
    await pool.query('INSERT INTO doctor_services VALUES ($1, $2)', [doctor, service]);
  }
  const users = [];
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  for (const role of ['PATIENT', 'PATIENT', 'ADMIN']) {
    const email = `${prefix}-${users.length}@example.test`;
    const phone = `9${String(Math.floor(Math.random() * 10000000)).padStart(7, '0')}`;
    const user = (
      await pool.query(
        `INSERT INTO users (full_name, email, phone, password_hash, role)
         VALUES ('Day Five Patient', $1, $2, $3, $4) RETURNING user_id AS id, email, role`,
        [email, phone, passwordHash, role],
      )
    ).rows[0];
    users.push(user);
  }
  const fixture = { service, doctors, users };
  await resetFixture(fixture);
  return fixture;
}

async function resetFixture({ service, doctors, users }) {
  await pool.query('DELETE FROM appointments WHERE user_id = ANY($1::int[])', [
    users.map((u) => u.id),
  ]);
  await pool.query('UPDATE users SET status = $1 WHERE user_id = ANY($2::int[])', [
    'ACTIVE',
    users.map((u) => u.id),
  ]);
  await pool.query(
    'UPDATE services SET is_active = TRUE, duration_minutes = 30 WHERE service_id = $1',
    [service],
  );
  await pool.query('UPDATE doctors SET is_active = TRUE WHERE doctor_id = ANY($1::int[])', [
    doctors,
  ]);
  await pool.query('DELETE FROM doctor_schedules WHERE doctor_id = ANY($1::int[])', [doctors]);
  for (const doctor of doctors) {
    await pool.query('INSERT INTO doctor_services VALUES ($1, $2) ON CONFLICT DO NOTHING', [
      doctor,
      service,
    ]);
    for (const date of new Set([DATE, NEXT_DATE])) {
      await pool.query(
        `INSERT INTO doctor_schedules (doctor_id, date, start_time, end_time)
         VALUES ($1, $2, '08:00', '18:00')`,
        [doctor, date],
      );
    }
  }
}

async function removeFixture(fixture) {
  if (!fixture) return;
  const { service, doctors, users } = fixture;
  await pool.query('DELETE FROM appointments WHERE user_id = ANY($1::int[])', [
    users.map((u) => u.id),
  ]);
  await pool.query('DELETE FROM doctor_schedules WHERE doctor_id = ANY($1::int[])', [doctors]);
  await pool.query('DELETE FROM doctor_services WHERE doctor_id = ANY($1::int[])', [doctors]);
  await pool.query('DELETE FROM doctors WHERE doctor_id = ANY($1::int[])', [doctors]);
  await pool.query('DELETE FROM services WHERE service_id = $1', [service]);
  await pool.query('DELETE FROM users WHERE user_id = ANY($1::int[])', [users.map((u) => u.id)]);
}

function bookingFor(fixture, time = '10:00', doctorIndex = 0) {
  return {
    serviceId: fixture.service,
    doctorId: fixture.doctors[doctorIndex],
    appointmentDate: DATE,
    appointmentTime: time,
  };
}

module.exports = {
  pool,
  DATE,
  NEXT_DATE,
  PASSWORD,
  createFixture,
  resetFixture,
  removeFixture,
  bookingFor,
};
