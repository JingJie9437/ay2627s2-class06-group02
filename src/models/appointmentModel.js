const pool = require('./db');
const { issueQueueTicket } = require('./Queue.model');

async function createAppointment(userId, serviceId, doctorId, date, time) {
  // Validate IDs
  if (
    !Number.isInteger(userId) ||
    userId <= 0 ||
    !Number.isInteger(serviceId) ||
    serviceId <= 0 ||
    !Number.isInteger(doctorId) ||
    doctorId <= 0
  ) {
    throw new Error('Invalid user, service, or doctor ID');
  }

  // Validate appointment date
  if (
    typeof date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(`${date}T00:00:00Z`)) ||
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date
  ) {
    throw new Error('Invalid appointment date');
  }

  // Validate appointment time
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error('Invalid appointment time');
  }

  // Get current Singapore date and time
  const now = new Date();

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Singapore',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const singaporeTime = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  const currentDate = `${singaporeTime.year}-${singaporeTime.month}-${singaporeTime.day}`;

  const currentTime = `${singaporeTime.hour}:${singaporeTime.minute}`;

  // Prevent appointments on past dates
  if (date < currentDate) {
    throw new Error('Cannot book an appointment in the past');
  }

  // Prevent appointments at or before the current minute today
  if (date === currentDate && time <= currentTime) {
    throw new Error('Cannot book an appointment in the past');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO appointments
                (user_id, service_id, doctor_id, appointment_date, appointment_time)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
      [userId, serviceId, doctorId, date, time],
    );

    await issueQueueTicket(client, rows[0]);
    await client.query('COMMIT');

    return rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505' && error.constraint === 'appointments_doctor_slot_unique') {
      throw new Error('This appointment slot is already booked', {
        cause: error,
      });
    }

    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  createAppointment,
};
