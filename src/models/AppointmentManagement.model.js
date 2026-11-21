'use strict';

const pool = require('./db');

const APPOINTMENT_COLUMNS = `
  appointment_id AS "appointmentId",
  user_id AS "userId",
  service_id AS "serviceId",
  doctor_id AS "doctorId",
  appointment_date::text AS "appointmentDate",
  appointment_time::text AS "appointmentTime",
  status,
  created_at AS "createdAt"
`;

module.exports.getPatientAppointments = async function getPatientAppointments(userId) {
  const { rows } = await pool.query(
    `SELECT ${APPOINTMENT_COLUMNS}
     FROM appointments
     WHERE user_id = $1
     ORDER BY appointment_date DESC,
              appointment_time DESC,
              appointment_id DESC`,
    [userId],
  );

  return rows;
};

module.exports.cancelPatientAppointment = async function cancelPatientAppointment(
  userId,
  appointmentId,
) {
  const { rows } = await pool.query(
    `UPDATE appointments
     SET status = 'CANCELLED'
     WHERE appointment_id = $1
       AND user_id = $2
       AND status = 'BOOKED'
       AND (appointment_date + appointment_time) > (NOW() AT TIME ZONE 'Asia/Singapore')
     RETURNING ${APPOINTMENT_COLUMNS}`,
    [appointmentId, userId],
  );

  return rows[0] || null;
};

module.exports.reschedulePatientAppointment = async function reschedulePatientAppointment(
  userId,
  appointmentId,
  appointmentDate,
  appointmentTime,
) {
  const { rows } = await pool.query(
    `UPDATE appointments
     SET appointment_date = $3,
         appointment_time = $4
     WHERE appointment_id = $1
       AND user_id = $2
       AND status = 'BOOKED'
       AND (appointment_date + appointment_time) > (NOW() AT TIME ZONE 'Asia/Singapore')
       AND ($3::date + $4::time) > (NOW() AT TIME ZONE 'Asia/Singapore')
     RETURNING ${APPOINTMENT_COLUMNS}`,
    [appointmentId, userId, appointmentDate, appointmentTime],
  );

  return rows[0] || null;
};
