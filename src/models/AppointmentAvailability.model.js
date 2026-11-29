'use strict';

function availabilityError(message, status = 409) {
  const error = new Error(message);
  error.status = status;
  return error;
}

/**
 * Must be called inside an active PostgreSQL transaction.
 *
 * All booking and rescheduling writers must acquire the
 * same doctor row lock before checking availability.
 *
 * excludeAppointmentId is used when rescheduling so an
 * appointment does not conflict with itself.
 */
async function validateDoctorAvailability(
  client,
  { userId, serviceId, doctorId, appointmentDate, appointmentTime, excludeAppointmentId = null },
) {
  // Serialize appointment writes for this doctor.
  const doctorResult = await client.query(
    `SELECT doctor_id, is_active
     FROM doctors
     WHERE doctor_id = $1
     FOR UPDATE`,
    [doctorId],
  );

  if (doctorResult.rows.length === 0 || !doctorResult.rows[0].is_active) {
    throw availabilityError('Doctor is unavailable.');
  }

  // Lock the service so its duration cannot change
  // during this availability check.
  const serviceResult = await client.query(
    `SELECT service_id, duration_minutes, is_active
     FROM services
     WHERE service_id = $1
     FOR SHARE`,
    [serviceId],
  );

  if (serviceResult.rows.length === 0 || !serviceResult.rows[0].is_active) {
    throw availabilityError('Service is unavailable.');
  }

  const durationMinutes = serviceResult.rows[0].duration_minutes;
  const [hour, minute] = appointmentTime.split(':').map(Number);
  if (hour * 60 + minute < 8 * 60 || hour * 60 + minute + durationMinutes > 20 * 60) {
    throw availabilityError(
      'The entire appointment must fit within clinic hours, 08:00 to 20:00.',
      400,
    );
  }

  // Confirm the doctor is assigned to the requested service.
  const assignmentResult = await client.query(
    `SELECT 1
     FROM doctor_services
     WHERE doctor_id = $1
       AND service_id = $2
     LIMIT 1`,
    [doctorId, serviceId],
  );

  if (assignmentResult.rows.length === 0) {
    throw availabilityError('Doctor does not provide the selected service.');
  }

  // The entire appointment must fit within one working period.
  const scheduleResult = await client.query(
    `SELECT schedule_id
     FROM doctor_schedules
     WHERE doctor_id = $1
       AND date = $2::date
       AND start_time <= $3::time
       AND end_time >= (
         ($2::date + $3::time) + $4::integer * INTERVAL '1 minute'
       )::time
       AND (($2::date + $3::time) + $4::integer * INTERVAL '1 minute')::date = $2::date
     LIMIT 1`,
    [doctorId, appointmentDate, appointmentTime, durationMinutes],
  );

  if (scheduleResult.rows.length === 0) {
    throw availabilityError('Appointment is outside doctor working hours.');
  }

  // Fail closed if an existing booking has no matching service
  // duration. Otherwise, check full interval overlaps.
  const conflictResult = await client.query(
    `SELECT a.appointment_id
     FROM appointments a
     LEFT JOIN services existing_service
       ON existing_service.service_id = a.service_id
     WHERE a.doctor_id = $1
       AND a.status IN ('BOOKED', 'CHECKED_IN')
       AND ($5::integer IS NULL OR a.appointment_id <> $5)
       AND (
         ((a.ends_at IS NULL OR existing_service.service_id IS NULL)
          AND (a.starts_at AT TIME ZONE 'Asia/Singapore')::date
              BETWEEN ($2::date - 1) AND $2::date)
         OR (
           a.ends_at IS NOT NULL
           AND a.starts_at < (
             (($2::date + $3::time) AT TIME ZONE 'Asia/Singapore')
             + $4::integer * INTERVAL '1 minute'
           )
           AND a.ends_at > (($2::date + $3::time) AT TIME ZONE 'Asia/Singapore')
         )
       )
     LIMIT 1`,
    [doctorId, appointmentDate, appointmentTime, durationMinutes, excludeAppointmentId],
  );

  if (conflictResult.rows.length > 0) {
    throw availabilityError('Doctor already has an overlapping appointment.');
  }

  // The caller holds this patient's row lock before taking the doctor lock.
  const patientConflict = await client.query(
    `SELECT appointment_id FROM appointments
     WHERE user_id = $1
       AND status IN ('BOOKED', 'CHECKED_IN')
       AND ($5::integer IS NULL OR appointment_id <> $5)
       AND (
         (ends_at IS NULL AND (starts_at AT TIME ZONE 'Asia/Singapore')::date
          BETWEEN ($2::date - 1) AND $2::date)
         OR (
           starts_at < ((($2::date + $3::time) AT TIME ZONE 'Asia/Singapore')
                        + $4::integer * INTERVAL '1 minute')
           AND ends_at > (($2::date + $3::time) AT TIME ZONE 'Asia/Singapore')
         )
       )
     LIMIT 1`,
    [userId, appointmentDate, appointmentTime, durationMinutes, excludeAppointmentId],
  );

  if (patientConflict.rows.length > 0) {
    throw availabilityError('You already have an overlapping appointment.');
  }

  // Locks may have waited past the requested start time. NOW() is fixed at
  // transaction start; use the wall clock immediately before the write.
  const futureResult = await client.query(
    `SELECT ($1::date + $2::time) >=
            (clock_timestamp() AT TIME ZONE 'Asia/Singapore') + INTERVAL '15 minutes' AS is_future,
            $1::date BETWEEN (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date
                         AND (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date + 3
              AS is_within_window,
            EXTRACT(MINUTE FROM $2::time)::int % 15 = 0
              AND EXTRACT(SECOND FROM $2::time) = 0 AS is_quarter_hour`,
    [appointmentDate, appointmentTime],
  );
  if (!futureResult.rows[0].is_future) {
    throw availabilityError('Appointments require at least 15 minutes of advance notice.', 400);
  }
  if (!futureResult.rows[0].is_within_window) {
    throw availabilityError('Book within four days including today (Singapore time).', 400);
  }
  if (!futureResult.rows[0].is_quarter_hour) {
    throw availabilityError('Choose a time in 15-minute intervals.', 400);
  }

  return { durationMinutes };
}

module.exports = {
  validateDoctorAvailability,
};
