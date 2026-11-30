'use strict';

const pool = require('./db');

// This is a preview. Booking still repeats the checks under transaction locks.
async function getAvailableAppointmentSlots(userId, serviceId, doctorId, appointmentId = null) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    if (appointmentId !== null) {
      const owned = await client.query(
        `SELECT appointment_id FROM appointments
         WHERE appointment_id = $1 AND user_id = $2 AND service_id = $3 AND doctor_id = $4
           AND status = 'BOOKED' AND starts_at >= clock_timestamp() + INTERVAL '1 hour'`,
        [appointmentId, userId, serviceId, doctorId],
      );
      if (!owned.rows.length) {
        const error = new Error('Appointment not found or cannot be rescheduled.');
        error.status = 404;
        throw error;
      }
    }
    const context = await client.query(
      `SELECT s.duration_minutes FROM services s
       JOIN doctor_services link ON link.service_id = s.service_id
       JOIN doctors d ON d.doctor_id = link.doctor_id
       WHERE s.service_id = $1 AND d.doctor_id = $2 AND s.is_active AND d.is_active`,
      [serviceId, doctorId],
    );
    if (!context.rows.length) {
      const error = new Error('This doctor and service are no longer available.');
      error.status = 409;
      throw error;
    }
    const duration = context.rows[0].duration_minutes;
    const {
      rows: [window],
    } = await client.query(
      `SELECT clock_timestamp() AS "serverNow",
         (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date::text AS "minDate",
         ((clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date + 3)::text AS "maxDate"`,
    );
    const { rows } = await client.query(
      `SELECT DISTINCT ds.date::text AS date, TO_CHAR(candidate, 'HH24:MI') AS time
       FROM doctor_schedules ds
       CROSS JOIN LATERAL generate_series(
         ds.date::timestamp,
         (ds.date + ds.end_time) - $3::int * INTERVAL '1 minute',
         INTERVAL '15 minutes'
       ) AS candidate
       WHERE ds.doctor_id = $2 AND ds.date BETWEEN $4::date AND $5::date
         AND candidate::time >= GREATEST(ds.start_time, TIME '08:00')
         AND candidate::time + $3::int * INTERVAL '1 minute' <= LEAST(ds.end_time, TIME '20:00')
         AND (candidate + $3::int * INTERVAL '1 minute')::date = ds.date
         AND (candidate AT TIME ZONE 'Asia/Singapore') >= clock_timestamp() + INTERVAL '15 minutes'
         AND NOT EXISTS (
           SELECT 1 FROM appointments a
           LEFT JOIN services original ON original.service_id = a.service_id
           WHERE a.status IN ('BOOKED', 'CHECKED_IN')
             AND ($6::int IS NULL OR a.appointment_id <> $6)
             AND (a.doctor_id = $2 OR a.user_id = $1)
             AND (
               ((a.ends_at IS NULL OR (a.doctor_id = $2 AND original.service_id IS NULL))
                AND (a.starts_at AT TIME ZONE 'Asia/Singapore')::date
                    BETWEEN ds.date - 1 AND ds.date)
               OR (a.starts_at < ((candidate + $3::int * INTERVAL '1 minute') AT TIME ZONE 'Asia/Singapore')
                   AND a.ends_at > (candidate AT TIME ZONE 'Asia/Singapore'))
             )
         )
       ORDER BY date, time`,
      [userId, doctorId, duration, window.minDate, window.maxDate, appointmentId],
    );
    await client.query('COMMIT');
    const dates = [];
    for (const row of rows) {
      let day = dates.find((item) => item.date === row.date);
      if (!day) {
        day = { date: row.date, slots: [] };
        dates.push(day);
      }
      day.slots.push(row.time);
    }
    return {
      ...window,
      timeZone: 'Asia/Singapore',
      intervalMinutes: 15,
      durationMinutes: duration,
      dates,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { getAvailableAppointmentSlots };
