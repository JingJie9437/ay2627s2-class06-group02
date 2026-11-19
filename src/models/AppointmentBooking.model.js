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

module.exports.createAppointment = async function createAppointment(userId, booking) {
  const { rows } = await pool.query(
    `INSERT INTO appointments (
       user_id,
       service_id,
       doctor_id,
       appointment_date,
       appointment_time,
       status
     )
     SELECT
       user_id,
       $2,
       $3,
       $4::date,
       $5::time,
       'BOOKED'
     FROM users
     WHERE user_id = $1
       AND role = 'PATIENT'
       AND status = 'ACTIVE'
     RETURNING ${APPOINTMENT_COLUMNS}`,
    [userId, booking.serviceId, booking.doctorId, booking.appointmentDate, booking.appointmentTime],
  );

  return rows[0] || null;
};
