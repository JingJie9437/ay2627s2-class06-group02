const pool = require('./db');
const createError = require('http-errors');
const { issueQueueTicket } = require('./Queue.model');

// Kept in SQL so all requests use the same clinic calendar, regardless of host timezone.
const CLINIC_TODAY = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date";

async function listTodayAppointments() {
  const { rows } = await pool.query(`
    SELECT a.appointment_id, a.doctor_id, a.service_id,
           a.appointment_time, a.status, u.full_name,
           COALESCE(s.name, 'Service #' || a.service_id::text) AS service_name,
           q.ticket_id, q.queue_number, q.status AS queue_status
    FROM appointments a
    JOIN users u ON u.user_id = a.user_id
    LEFT JOIN services s ON s.service_id = a.service_id
    LEFT JOIN queue_tickets q ON q.appointment_id = a.appointment_id
    WHERE a.appointment_date = ${CLINIC_TODAY}
    ORDER BY a.appointment_time, a.appointment_id
  `);
  return rows;
}

async function checkInAppointment(appointmentId, { reuseExisting = false } = {}) {
  if (!Number.isSafeInteger(appointmentId) || appointmentId < 1 || appointmentId > 2147483647) {
    throw createError(400, 'Enter a valid appointment ID.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Serialize requests for the same appointment before issuing any number.
    const { rows } = await client.query(
      `SELECT appointment_id, doctor_id, service_id, status,
              appointment_date = ${CLINIC_TODAY} AS is_today
       FROM appointments WHERE appointment_id = $1 FOR UPDATE`,
      [appointmentId],
    );
    const appointment = rows[0];
    if (!appointment) throw createError(404, 'Appointment not found.');
    if (reuseExisting && appointment.status === 'CHECKED_IN' && appointment.is_today) {
      const existing = await client.query(
        `SELECT * FROM queue_tickets WHERE appointment_id=$1
        AND service_id=$2 AND doctor_id=$3 AND queue_date=${CLINIC_TODAY}
        AND status IN ('WAITING','CALLED','IN_CONSULTATION')`,
        [appointmentId, appointment.service_id, appointment.doctor_id],
      );
      if (!existing.rows[0])
        throw createError(409, 'Check-in and ticket do not match. Please review this booking.');
      await client.query('COMMIT');
      return existing.rows[0];
    }
    if (appointment.status !== 'BOOKED') {
      throw createError(409, 'Only booked appointments can be checked in.');
    }
    if (!appointment.is_today) {
      throw createError(409, 'Check-in is only available on the appointment date.');
    }

    const existingTicket = await client.query(
      'SELECT ticket_id FROM queue_tickets WHERE appointment_id=$1',
      [appointmentId],
    );
    if (existingTicket.rows.length) {
      throw createError(
        409,
        'This booking already has a ticket. Please review its appointment state.',
      );
    }

    // The same transaction and locked appointment feed the patient-tracking allocator.
    const ticket = await issueQueueTicket(client, appointment);
    await client.query("UPDATE appointments SET status = 'CHECKED_IN' WHERE appointment_id = $1", [
      appointmentId,
    ]);
    await client.query('COMMIT');
    return ticket;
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
