'use strict';

const pool = require('./db');
const { notifyAppointment } = require('../services/notification.service');
const { validateDoctorAvailability } = require('./AppointmentAvailability.model');
const { issueQueueTicket } = require('./Queue.model');

const APPOINTMENT_COLUMNS = require('./Appointment.columns');

module.exports.createAppointment = async function createAppointment(userId, booking) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Confirm the patient exists and is active.
    const patientResult = await client.query(
      `SELECT user_id
       FROM users
       WHERE user_id = $1
         AND role = 'PATIENT'
         AND status = 'ACTIVE'
       FOR UPDATE`,
      [userId],
    );

    if (patientResult.rows.length === 0) {
      const error = new Error('Active patient account not found.');
      error.status = 403;
      throw error;
    }

    // Recheck the appointment time at transaction execution.
    const futureResult = await client.query(
      `SELECT (
         $1::date + $2::time
       ) >= (clock_timestamp() AT TIME ZONE 'Asia/Singapore') + INTERVAL '15 minutes' AS is_future`,
      [booking.appointmentDate, booking.appointmentTime],
    );

    if (!futureResult.rows[0].is_future) {
      const error = new Error('Appointments require at least 15 minutes of advance notice.');
      error.status = 400;
      throw error;
    }

    // Lock the doctor and validate the complete appointment interval.
    const { durationMinutes } = await validateDoctorAvailability(client, { ...booking, userId });

    const { rows } = await client.query(
      `INSERT INTO appointments (
         user_id,
         service_id,
         doctor_id,
         appointment_date,
         appointment_time,
         duration_minutes,
         status
       )
       VALUES ($1, $2, $3, $4::date, $5::time, $6, 'BOOKED')
       RETURNING ${APPOINTMENT_COLUMNS}`,
      [
        userId,
        booking.serviceId,
        booking.doctorId,
        booking.appointmentDate,
        booking.appointmentTime,
        durationMinutes,
      ],
    );

    await issueQueueTicket(client, rows[0]);
    await notifyAppointment(client, rows[0], 'appointment.booked');
    await client.query('COMMIT');

    return rows[0];
  } catch (error) {
    await client.query('ROLLBACK');

    // Handle the existing unique doctor/start-time index.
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
