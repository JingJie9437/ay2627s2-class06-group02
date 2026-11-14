const pool = require('./db');
const createError = require('http-errors');

// Kept in SQL so all requests use the same clinic calendar, regardless of host timezone.
const CLINIC_TODAY = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date";

async function listTodayAppointments() {
  const { rows } = await pool.query(`
    SELECT a.appointment_id, a.doctor_id, a.service_id,
           a.appointment_time, a.status, u.full_name,
           q.ticket_id, q.queue_number, q.status AS queue_status
    FROM appointments a
    JOIN users u ON u.user_id = a.user_id
    LEFT JOIN queue_tickets q ON q.appointment_id = a.appointment_id
    WHERE a.appointment_date = ${CLINIC_TODAY}
    ORDER BY a.appointment_time, a.appointment_id
  `);
  return rows;
}

async function checkInAppointment(appointmentId) {
  if (!Number.isSafeInteger(appointmentId) || appointmentId < 1 || appointmentId > 2147483647) {
    throw createError(400, 'Enter a valid appointment ID.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Serialize requests for the same appointment before issuing any number.
    const { rows } = await client.query(
      `SELECT appointment_id, doctor_id, status,
              appointment_date = ${CLINIC_TODAY} AS is_today
       FROM appointments WHERE appointment_id = $1 FOR UPDATE`,
      [appointmentId],
    );
    const appointment = rows[0];
    if (!appointment) throw createError(404, 'Appointment not found.');
    if (appointment.status !== 'BOOKED') {
      throw createError(409, 'Only booked appointments can be checked in.');
    }
    if (!appointment.is_today) {
      throw createError(409, 'Check-in is only available on the appointment date.');
    }

    // Atomic counter avoids MAX()+1 races across different appointments.
    const counter = await client.query(
      `INSERT INTO queue_counters (doctor_id, queue_date, last_number)
       VALUES ($1, ${CLINIC_TODAY}, 1)
       ON CONFLICT (doctor_id, queue_date)
       DO UPDATE SET last_number = queue_counters.last_number + 1
       RETURNING last_number, queue_date`,
      [appointment.doctor_id],
    );
    const { last_number: number, queue_date: date } = counter.rows[0];
    const ticket = await client.query(
      `INSERT INTO queue_tickets (appointment_id, doctor_id, queue_date, queue_number)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [appointmentId, appointment.doctor_id, date, number],
    );
    await client.query("UPDATE appointments SET status = 'CHECKED_IN' WHERE appointment_id = $1", [
      appointmentId,
    ]);
    await client.query('COMMIT');
    return ticket.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      throw createError(409, 'This appointment already has a queue ticket.');
    }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { listTodayAppointments, checkInAppointment };
