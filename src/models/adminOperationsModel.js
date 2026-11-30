const pool = require('./db');
const { issueQueueTicket } = require('./Queue.model');
const { lockPatient, notifyEvent } = require('../services/notification.service');
const createError = require('http-errors');
const TODAY = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date";

async function getDashboardSummary(date) {
  const { rows } = await pool.query(
    `SELECT
    COUNT(*)::int AS appointments,
    COUNT(*) FILTER (WHERE a.status = 'CHECKED_IN')::int AS checked_in,
    COUNT(*) FILTER (WHERE a.status = 'COMPLETED')::int AS completed,
    COUNT(*) FILTER (WHERE q.status = 'WAITING' AND a.status = 'CHECKED_IN')::int AS waiting,
    COUNT(*) FILTER (WHERE q.status = 'CALLED')::int AS called
    FROM appointments a LEFT JOIN queue_tickets q USING (appointment_id)
    WHERE a.appointment_date = COALESCE($1::date, ${TODAY})`,
    [date || null],
  );
  return rows[0];
}

async function listAppointments({ date, search, doctorId, serviceId, status } = {}) {
  const { rows } = await pool.query(
    `SELECT a.appointment_id, a.doctor_id, a.service_id,
    a.appointment_date::text, a.appointment_time, a.status, u.full_name,
    'QN-' || LPAD(a.appointment_id::text, GREATEST(6, LENGTH(a.appointment_id::text)), '0') AS booking_reference,
    COALESCE(d.name, 'Doctor #' || a.doctor_id::text) AS doctor_name,
    COALESCE(s.name, 'Service #' || a.service_id::text) AS service_name,
    q.ticket_id, q.queue_number, q.status AS queue_status
    FROM appointments a JOIN users u ON u.user_id = a.user_id
    LEFT JOIN doctors d ON d.doctor_id = a.doctor_id
    LEFT JOIN services s ON s.service_id = a.service_id
    LEFT JOIN queue_tickets q ON q.appointment_id = a.appointment_id
    WHERE a.appointment_date = COALESCE($1::date, ${TODAY})
      AND ($2::text IS NULL OR POSITION(LOWER($2) IN LOWER(u.full_name)) > 0
        OR POSITION(LOWER($2) IN LOWER('QN-' || LPAD(a.appointment_id::text, GREATEST(6, LENGTH(a.appointment_id::text)), '0'))) > 0
        OR a.appointment_id::text = $2)
      AND ($3::int IS NULL OR a.doctor_id = $3)
      AND ($4::int IS NULL OR a.service_id = $4)
      AND ($5::text IS NULL OR a.status = $5)
    ORDER BY a.appointment_time, a.appointment_id`,
    [date || null, search || null, doctorId || null, serviceId || null, status || null],
  );
  return rows;
}

async function listRooms() {
  const { rows } = await pool.query(`
    SELECT room AS room_number, q.service_id, s.name AS service_name
    FROM generate_series(1, 3) AS room
    LEFT JOIN queue_tickets q ON q.room_number = room AND q.status = 'CALLED'
    LEFT JOIN services s ON s.service_id = q.service_id
    ORDER BY room`);
  return rows;
}

async function listQueue(serviceId) {
  const { rows } = await pool.query(
    `SELECT q.*, a.status AS appointment_status, u.full_name,
    COALESCE(d.name, 'Doctor #' || a.doctor_id::text) AS doctor_name,
    COALESCE(s.name, 'Service #' || q.service_id::text) AS service_name
    FROM queue_tickets q JOIN appointments a USING (appointment_id)
    JOIN users u ON u.user_id = a.user_id
    LEFT JOIN doctors d ON d.doctor_id = a.doctor_id
    LEFT JOIN services s ON s.service_id = q.service_id
    WHERE q.service_id = $1 AND (q.queue_date = ${TODAY}
      OR (q.status = 'CALLED' AND q.room_number IS NOT NULL))
      AND a.service_id = q.service_id AND a.appointment_date = q.queue_date
      AND a.status IN ('CHECKED_IN', 'COMPLETED')
    ORDER BY q.queue_number`,
    [serviceId],
  );
  return rows;
}

async function inTransaction(action) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function checkInAppointment(appointmentId) {
  return inTransaction(async (client) => {
    const owner = (
      await client.query('SELECT user_id FROM appointments WHERE appointment_id=$1', [
        appointmentId,
      ])
    ).rows[0];
    if (!owner) throw createError(404, 'Appointment not found.');
    if (!(await lockPatient(client, owner.user_id)))
      throw createError(409, 'The patient account is suspended or deleted.');
    const { rows } = await client.query(
      `SELECT appointment_id, user_id, service_id, status, appointment_date = ${TODAY} AS is_today
       FROM appointments WHERE appointment_id = $1 FOR UPDATE`,
      [appointmentId],
    );
    const appointment = rows[0];
    if (!appointment) throw createError(404, 'Appointment not found.');
    if (!appointment.is_today) {
      throw createError(409, 'Check-in is only available on the appointment date.');
    }

    if (!['BOOKED', 'CHECKED_IN', 'COMPLETED'].includes(appointment.status))
      throw createError(409, 'Only booked appointments can be checked in.');

    const {
      rows: [existingTicket],
    } = await client.query(
      `SELECT * FROM queue_tickets WHERE appointment_id = $1 AND service_id = $2
       AND queue_date = ${TODAY}`,
      [appointmentId, appointment.service_id],
    );
    const patient = await client.query(
      "SELECT 1 FROM users WHERE user_id=$1 AND role='PATIENT' AND status='ACTIVE' AND deleted_at IS NULL",
      [appointment.user_id],
    );
    if (!patient.rows.length)
      throw createError(409, 'The patient account is suspended or deleted.');
    if (appointment.status === 'COMPLETED')
      throw createError(409, 'Completed appointments cannot be checked in.');
    const ticket =
      existingTicket ||
      (await issueQueueTicket(client, {
        appointmentId,
        userId: appointment.user_id,
        serviceId: appointment.service_id,
        appointmentDate: new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Singapore',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date()),
      }));
    const ticketMatches = await client.query(
      `SELECT 1 FROM queue_tickets WHERE ticket_id=$1 AND appointment_id=$2 AND service_id=$3 AND queue_date=${TODAY}`,
      [ticket.ticket_id, appointmentId, appointment.service_id],
    );
    if (!ticketMatches.rows.length)
      throw createError(409, 'The appointment and queue ticket do not match.');
    if (
      appointment.status === 'CHECKED_IN' &&
      ['WAITING', 'CALLED'].includes(ticket.status) &&
      ticket.checked_in_at
    )
      return ticket;
    if (appointment.status === 'COMPLETED' && ticket.status === 'COMPLETED') return ticket;
    if (!['BOOKED', 'CHECKED_IN'].includes(appointment.status) || ticket.status !== 'WAITING')
      throw createError(409, 'The appointment and queue ticket do not match.');

    await client.query("UPDATE appointments SET status = 'CHECKED_IN' WHERE appointment_id = $1", [
      appointmentId,
    ]);
    const {
      rows: [checkedInTicket],
    } = await client.query(
      `UPDATE queue_tickets SET checked_in_at = CURRENT_TIMESTAMP
       WHERE ticket_id = $1 RETURNING *`,
      [ticket.ticket_id],
    );
    return checkedInTicket;
  });
}

// The shared allocator creates this per-service, per-day row. Lock it to
// serialize Call next and Complete for that queue.
async function lockServiceQueue(client, serviceId, date = null) {
  const { rows } = await client.query(
    `SELECT service_id FROM queue_counters
    WHERE service_id = $1 AND queue_date = COALESCE($2::date, ${TODAY}) FOR UPDATE`,
    [serviceId, date],
  );
  if (!rows.length) throw createError(409, 'No queue has been issued for this service today.');
}

async function callNext(serviceId, expectedTicketId, roomNumber) {
  return inTransaction(async (client) => {
    const recipient = (
      await client.query(
        'SELECT a.user_id FROM queue_tickets q JOIN appointments a USING(appointment_id) WHERE q.ticket_id=$1 AND q.service_id=$2',
        [expectedTicketId, serviceId],
      )
    ).rows[0];
    if (!recipient || !(await lockPatient(client, recipient.user_id)))
      throw createError(409, 'The patient account is unavailable.');
    await lockServiceQueue(client, serviceId);
    const active = await client.query(
      `SELECT ticket_id FROM queue_tickets
      WHERE service_id=$1 AND status = 'CALLED'
        AND (queue_date=${TODAY} OR room_number IS NOT NULL) LIMIT 1`,
      [serviceId],
    );
    if (active.rows.length)
      throw createError(409, 'Complete the current patient before calling another.');
    const { rows } = await client.query(
      `SELECT q.* FROM queue_tickets q JOIN appointments a USING (appointment_id)
      WHERE q.service_id=$1 AND q.queue_date=${TODAY} AND q.status='WAITING'
        AND a.status='CHECKED_IN' AND a.service_id=q.service_id AND a.appointment_date=q.queue_date
      ORDER BY q.queue_number LIMIT 1 FOR UPDATE OF q`,
      [serviceId],
    );
    if (!rows[0]) throw createError(409, 'No waiting patients for this service.');
    const ticket = rows[0];
    if (ticket.ticket_id !== expectedTicketId) {
      throw createError(409, 'The front of the queue changed. Refresh and try again.');
    }
    const appointment = await client.query(
      `SELECT status,service_id,
      appointment_date=${TODAY} AS is_today FROM appointments
      WHERE appointment_id=$1 FOR UPDATE`,
      [ticket.appointment_id],
    );
    const booked = appointment.rows[0];
    if (
      !booked ||
      !booked.is_today ||
      booked.status !== 'CHECKED_IN' ||
      booked.service_id !== ticket.service_id
    ) {
      throw createError(
        409,
        'Queue and appointment do not match. Ask the team to review this booking.',
      );
    }
    let called;
    try {
      called = await client.query(
        `UPDATE queue_tickets SET status='CALLED', called_at=CURRENT_TIMESTAMP, room_number=$2
         WHERE ticket_id=$1 RETURNING *`,
        [ticket.ticket_id, roomNumber],
      );
    } catch (error) {
      if (error.code === '23505' && error.constraint === 'queue_tickets_active_room_key')
        throw createError(409, 'That room is occupied. Choose another available room.');
      throw error;
    }
    await notifyEvent(
      {
        type: 'queue.called',
        userId: recipient.user_id,
        eventKey: 'ticket:' + ticket.ticket_id + ':called',
        message: `Your queue number is being called. Please proceed to Room ${called.rows[0].room_number}.`,
      },
      client,
    );
    return called.rows[0];
  });
}

async function completeTicket(ticketId) {
  return inTransaction(async (client) => {
    const lookup = await client.query(
      `SELECT service_id, queue_date::text FROM queue_tickets
       WHERE ticket_id=$1 AND (queue_date=${TODAY} OR room_number IS NOT NULL)`,
      [ticketId],
    );
    if (!lookup.rows[0]) throw createError(404, 'Queue ticket not found.');
    await lockServiceQueue(client, lookup.rows[0].service_id, lookup.rows[0].queue_date);
    const { rows } = await client.query(
      `SELECT * FROM queue_tickets WHERE ticket_id=$1 FOR UPDATE`,
      [ticketId],
    );
    const ticket = rows[0];
    if (ticket?.status === 'COMPLETED') return ticket;
    if (!ticket || ticket.status !== 'CALLED')
      throw createError(409, 'Only a called ticket can be completed.');
    const updated = await client.query(
      `UPDATE appointments SET status='COMPLETED'
      WHERE appointment_id=$1 AND service_id=$2
        AND appointment_date=$3::date AND status='CHECKED_IN' RETURNING appointment_id`,
      [ticket.appointment_id, ticket.service_id, lookup.rows[0].queue_date],
    );
    if (!updated.rows.length)
      throw createError(409, 'Queue and appointment do not match an active visit today.');
    const completed = await client.query(
      `UPDATE queue_tickets
      SET status='COMPLETED',completed_at=CURRENT_TIMESTAMP WHERE ticket_id=$1 RETURNING *`,
      [ticketId],
    );
    return completed.rows[0];
  });
}

module.exports = {
  getDashboardSummary,
  listAppointments,
  checkInAppointment,
  listRooms,
  listQueue,
  callNext,
  completeTicket,
};
