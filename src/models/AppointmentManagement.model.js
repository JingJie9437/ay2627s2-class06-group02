'use strict';

const pool = require('./db');
const { notifyAppointment, lockPatient } = require('../services/notification.service');
const { validateDoctorAvailability } = require('./AppointmentAvailability.model');
const { moveQueueTicket } = require('./Queue.model');

const APPOINTMENT_COLUMNS = require('./Appointment.columns');

module.exports.getPatientAppointments = async function getPatientAppointments(userId) {
  const { rows } = await pool.query(
    `SELECT ${APPOINTMENT_COLUMNS},
            services.name AS "serviceName",
            doctors.name AS "doctorName"
     FROM appointments
     LEFT JOIN services ON services.service_id = appointments.service_id
                       AND NOT appointments.legacy_catalog_unverified
     LEFT JOIN doctors ON doctors.doctor_id = appointments.doctor_id
                      AND NOT appointments.legacy_catalog_unverified
     WHERE appointments.user_id = $1
     ORDER BY appointments.starts_at DESC, appointments.appointment_id DESC`,
    [userId],
  );

  return rows;
};

module.exports.cancelPatientAppointment = async function cancelPatientAppointment(
  userId,
  appointmentId,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (!(await lockPatient(client, userId))) {
      await client.query('ROLLBACK');
      return null;
    }
    // Lock first, then check the wall clock in a separate statement. A request
    // may have crossed the one-hour change cutoff while waiting.
    const locked = await client.query(
      `SELECT appointment_id FROM appointments
       WHERE appointment_id = $1 AND user_id = $2 AND status = 'BOOKED'
       FOR UPDATE`,
      [appointmentId, userId],
    );
    if (locked.rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }
    const { rows } = await client.query(
      `UPDATE appointments
       SET status = 'CANCELLED'
       WHERE appointment_id = $1
         AND user_id = $2
         AND status = 'BOOKED'
         AND starts_at >= clock_timestamp() + INTERVAL '1 hour'
       RETURNING ${APPOINTMENT_COLUMNS}`,
      [appointmentId, userId],
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }
    await notifyAppointment(client, rows[0], 'appointment.cancelled');
    await client.query('COMMIT');
    return rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

module.exports.reschedulePatientAppointment = async function reschedulePatientAppointment(
  userId,
  appointmentId,
  appointmentDate,
  appointmentTime,
) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Use the same patient -> doctor -> appointment lock order as booking.
    // This also serializes one patient's requests across different doctors.
    const patientResult = await client.query(
      `SELECT user_id FROM users
       WHERE user_id = $1 AND role = 'PATIENT' AND status = 'ACTIVE'
       FOR UPDATE`,
      [userId],
    );

    if (patientResult.rows.length === 0) {
      const error = new Error('Active patient account not found.');
      error.status = 403;
      throw error;
    }

    // Read appointment ownership and doctor without acquiring a row lock.
    const lookupResult = await client.query(
      `SELECT service_id, doctor_id
       FROM appointments
       WHERE appointment_id = $1
         AND user_id = $2
         AND status = 'BOOKED'
         AND starts_at >= clock_timestamp() + INTERVAL '1 hour'`,
      [appointmentId, userId],
    );

    if (lookupResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    const existing = lookupResult.rows[0];

    const futureResult = await client.query(
      `SELECT ($1::date + $2::time) >=
              (clock_timestamp() AT TIME ZONE 'Asia/Singapore') + INTERVAL '15 minutes' AS is_future`,
      [appointmentDate, appointmentTime],
    );

    if (!futureResult.rows[0].is_future) {
      const error = new Error('Appointments require at least 15 minutes of advance notice.');
      error.status = 400;
      throw error;
    }

    // Acquire the doctor lock before locking the appointment.
    const doctorResult = await client.query(
      `SELECT doctor_id
       FROM doctors
       WHERE doctor_id = $1
       FOR UPDATE`,
      [existing.doctor_id],
    );

    if (doctorResult.rows.length === 0) {
      const error = new Error('Doctor is unavailable.');
      error.status = 409;
      throw error;
    }

    // Recheck ownership and eligibility after acquiring locks.
    const lockedResult = await client.query(
      `SELECT service_id, doctor_id, appointment_date::text AS appointment_date
       FROM appointments
       WHERE appointment_id = $1
         AND user_id = $2
         AND status = 'BOOKED'
         AND starts_at >= clock_timestamp() + INTERVAL '1 hour'
       FOR UPDATE`,
      [appointmentId, userId],
    );

    if (lockedResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    const locked = lockedResult.rows[0];

    if (locked.doctor_id !== existing.doctor_id) {
      const error = new Error('Appointment doctor changed during rescheduling.');
      error.status = 409;
      throw error;
    }

    const { durationMinutes } = await validateDoctorAvailability(client, {
      userId,
      serviceId: locked.service_id,
      doctorId: locked.doctor_id,
      appointmentDate,
      appointmentTime,
      excludeAppointmentId: appointmentId,
    });

    const { rows } = await client.query(
      `UPDATE appointments
       SET appointment_date = $3::date,
           appointment_time = $4::time,
           duration_minutes = $5
       WHERE appointment_id = $1
         AND user_id = $2
         AND status = 'BOOKED'
         AND starts_at >= clock_timestamp() + INTERVAL '1 hour'
       RETURNING ${APPOINTMENT_COLUMNS}`,
      [appointmentId, userId, appointmentDate, appointmentTime, durationMinutes],
    );

    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    if (locked.appointment_date !== appointmentDate) {
      await moveQueueTicket(client, rows[0]);
    }
    await notifyAppointment(client, rows[0], 'appointment.rescheduled');
    await client.query('COMMIT');
    return rows[0];
  } catch (error) {
    await client.query('ROLLBACK');

    if (
      error.code === '23505' &&
      ['appointments_active_doctor_slot_unique', 'appointments_doctor_slot_unique'].includes(
        error.constraint,
      )
    ) {
      const conflict = new Error('Doctor already has an appointment at this time.');
      conflict.status = 409;
      throw conflict;
    }

    throw error;
  } finally {
    client.release();
  }
};

module.exports.getPatientAppointmentHistory = async function (userId, appointmentId) {
  const owned = await pool.query(
    'SELECT appointment_id FROM appointments WHERE appointment_id=$1 AND user_id=$2',
    [appointmentId, userId],
  );
  if (!owned.rows.length) return null;
  const { rows } = await pool.query(
    'SELECT event_type AS "eventType", recorded_at AS "recordedAt", previous_starts_at AS "previousStartsAt", starts_at AS "startsAt", status FROM appointment_events WHERE appointment_id=$1 ORDER BY event_id',
    [appointmentId],
  );
  return rows;
};
