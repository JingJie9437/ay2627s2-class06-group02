
const pool = require('./db');
const { assertCurrentWorkingDate } = require('../validators/workingPeriod.validator');

// Retrieve all doctor schedules for Admin.
async function getAllSchedules() {
  const { rows } = await pool.query(
    `SELECT
       ds.schedule_id,
       ds.doctor_id,
       d.name AS doctor_name,
       ds.date::text AS date,
       ds.start_time,
       ds.end_time
     FROM doctor_schedules ds
     JOIN doctors d ON ds.doctor_id = d.doctor_id
     ORDER BY ds.date, ds.start_time`
  );

  return rows;
}

// Retrieve working periods for one doctor.
async function getSchedulesByDoctor(doctorId) {
  const { rows } = await pool.query(
    `SELECT
       ds.schedule_id,
       ds.doctor_id,
       d.name AS doctor_name,
       ds.date::text AS date,
       ds.start_time,
       ds.end_time
     FROM doctor_schedules ds
     JOIN doctors d ON ds.doctor_id = d.doctor_id
     WHERE ds.doctor_id = $1
     ORDER BY ds.date, ds.start_time`,
    [doctorId]
  );

  return rows;
}

// Create a doctor working schedule
async function createSchedule(doctorId, date, startTime, endTime) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Lock this doctor while checking and creating a schedule.
    // This prevents concurrent requests from creating overlaps.
    const doctorResult = await client.query(
      `SELECT doctor_id, is_active
       FROM doctors
       WHERE doctor_id = $1
       FOR UPDATE`,
      [doctorId]
    );

    if (doctorResult.rows.length === 0) {
      const error = new Error('Doctor not found.');
      error.status = 404;
      throw error;
    }

    if (!doctorResult.rows[0].is_active) {
      const error = new Error('Cannot schedule an inactive doctor.');
      error.status = 409;
      throw error;
    }

    // The request may have crossed Singapore midnight while waiting for the lock.
    assertCurrentWorkingDate(date);

    // Check whether this doctor already has an overlapping schedule
    const conflictResult = await client.query(
      `SELECT schedule_id
       FROM doctor_schedules
       WHERE doctor_id = $1
         AND date = $2
         AND start_time < $4
         AND end_time > $3
       LIMIT 1`,
      [doctorId, date, startTime, endTime]
    );

    if (conflictResult.rows.length > 0) {
      const error = new Error(
        'This doctor already has an overlapping schedule.'
      );
      error.status = 409;
      throw error;
    }

    // Save the new working schedule
    const { rows } = await client.query(
      `INSERT INTO doctor_schedules
         (doctor_id, date, start_time, end_time)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [doctorId, date, startTime, endTime]
    );

    await client.query('COMMIT');

    return rows[0];

  } catch (error) {
    await client.query('ROLLBACK');
    throw error;

  } finally {
    client.release();
  }
}
// Update an existing doctor working schedule
async function updateSchedule(scheduleId, date, startTime, endTime) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Find the doctor who owns this schedule
    const current = await client.query(
      `SELECT doctor_id
       FROM doctor_schedules
       WHERE schedule_id = $1`,
      [scheduleId]
    );

    if (current.rows.length === 0) {
      const error = new Error('Schedule not found.');
      error.status = 404;
      throw error;
    }

    const doctorId = current.rows[0].doctor_id;

    // Lock the doctor while checking and updating schedules
    const doctorResult = await client.query(
      `SELECT doctor_id, is_active
       FROM doctors
       WHERE doctor_id = $1
       FOR UPDATE`,
      [doctorId]
    );

    if (
      doctorResult.rows.length === 0 ||
      !doctorResult.rows[0].is_active
    ) {
      const error = new Error('Doctor is unavailable.');
      error.status = 409;
      throw error;
    }

    // Lock the schedule and confirm it still exists
    const lockedSchedule = await client.query(
      `SELECT schedule_id
       FROM doctor_schedules
       WHERE schedule_id = $1
       FOR UPDATE`,
      [scheduleId]
    );

    if (lockedSchedule.rows.length === 0) {
      const error = new Error('Schedule not found.');
      error.status = 404;
      throw error;
    }

    assertCurrentWorkingDate(date);

    // Clinic-only databases have no appointments table. Check the original
    // working period while holding the doctor lock when bookings are available.
    const { rows: [schema] } = await client.query(
      "SELECT to_regclass('public.appointments') AS appointments"
    );
    if (schema.appointments) {
      // Older tables may lack a booked-duration snapshot. Treat those bookings
      // as possible overlaps since the current service duration can change.
      const { rows: bookings } = await client.query(
        `SELECT 1
         FROM doctor_schedules ds
         JOIN public.appointments a
           ON a.doctor_id = ds.doctor_id
          AND a.appointment_date = ds.date
         CROSS JOIN LATERAL (
           SELECT (to_jsonb(a)->>'duration_minutes')::integer AS duration_minutes
         ) booked
         WHERE ds.schedule_id = $1
           AND a.status IS DISTINCT FROM 'CANCELLED'
           AND a.appointment_time < ds.end_time
           AND (
             booked.duration_minutes IS NULL
             OR a.appointment_date + a.appointment_time
                + booked.duration_minutes * INTERVAL '1 minute' > ds.date + ds.start_time
           )
         LIMIT 1`,
        [scheduleId]
      );

      if (bookings.length > 0) {
        const error = new Error('Cannot change working hours that contain existing appointments.');
        error.status = 409;
        throw error;
      }
    }

    // Check for overlaps with OTHER schedules
    const conflict = await client.query(
      `SELECT schedule_id
       FROM doctor_schedules
       WHERE doctor_id = $1
         AND schedule_id <> $2
         AND date = $3
         AND start_time < $5
         AND end_time > $4
       LIMIT 1`,
      [doctorId, scheduleId, date, startTime, endTime]
    );

    if (conflict.rows.length > 0) {
      const error = new Error(
        'Updated working hours overlap another schedule.'
      );
      error.status = 409;
      throw error;
    }

    // Update the existing schedule
    const { rows } = await client.query(
      `UPDATE doctor_schedules
       SET date = $1,
           start_time = $2,
           end_time = $3
       WHERE schedule_id = $4
       RETURNING *`,
      [date, startTime, endTime, scheduleId]
    );

    await client.query('COMMIT');

    return rows[0];

  } catch (error) {
    await client.query('ROLLBACK');
    throw error;

  } finally {
    client.release();
  }
}


async function deleteSchedule(scheduleId) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Find the doctor who owns this schedule.
    const current = await client.query(
      `SELECT doctor_id
       FROM doctor_schedules
       WHERE schedule_id = $1`,
      [scheduleId]
    );

    if (current.rows.length === 0) {
      const error = new Error('Schedule not found.');
      error.status = 404;
      throw error;
    }

    const doctorId = current.rows[0].doctor_id;

    // Lock the doctor to coordinate scheduling changes.
    await client.query(
      `SELECT doctor_id
       FROM doctors
       WHERE doctor_id = $1
       FOR UPDATE`,
      [doctorId]
    );

    // Lock and recheck the schedule.
    const schedule = await client.query(
      `SELECT schedule_id
       FROM doctor_schedules
       WHERE schedule_id = $1
       FOR UPDATE`,
      [scheduleId]
    );

    if (schedule.rows.length === 0) {
      const error = new Error('Schedule not found.');
      error.status = 404;
      throw error;
    }

    // Refuse deletion if the appointment schema is unavailable.
    const schemaCheck = await client.query(
      `SELECT
         to_regclass('appointments') AS appointments,
         to_regclass('services') AS services`
    );

    const tables = schemaCheck.rows[0];

    if (!tables.appointments || !tables.services) {
      const error = new Error(
        'Cannot verify existing bookings. Appointment integration is required.'
      );
      error.status = 409;
      throw error;
    }

    // Check bookings that overlap this working period.
    const bookings = await client.query(
      `SELECT a.appointment_id
       FROM doctor_schedules ds
       JOIN appointments a
         ON a.doctor_id = ds.doctor_id
        AND a.appointment_date = ds.date
       LEFT JOIN services s
         ON s.service_id = a.service_id
       WHERE ds.schedule_id = $1
         AND a.status <> 'CANCELLED'
         AND (
           s.service_id IS NULL
           OR (
             a.appointment_time < ds.end_time
             AND (
               a.appointment_time
               + s.duration_minutes * INTERVAL '1 minute'
             ) > ds.start_time
           )
         )
       LIMIT 1`,
      [scheduleId]
    );

    if (bookings.rows.length > 0) {
      const error = new Error(
        'Cannot delete a schedule with existing appointments.'
      );
      error.status = 409;
      throw error;
    }

    const { rows } = await client.query(
      `DELETE FROM doctor_schedules
       WHERE schedule_id = $1
       RETURNING *`,
      [scheduleId]
    );

    await client.query('COMMIT');
    return rows[0];

  } catch (error) {
    await client.query('ROLLBACK');
    throw error;

  } finally {
    client.release();
  }
}


module.exports = {
  getAllSchedules,
  getSchedulesByDoctor,
  createSchedule,
  updateSchedule,
  deleteSchedule
};
