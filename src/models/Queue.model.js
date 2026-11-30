const pool = require('./db');
const createError = require('http-errors');

const QUEUE_STATUSES = Object.freeze({
  WAITING: 'WAITING',
  CALLED: 'CALLED',
  COMPLETED: 'COMPLETED',
});

const QUEUE_TRANSITIONS = Object.freeze({
  WAITING: [QUEUE_STATUSES.CALLED],
  CALLED: [QUEUE_STATUSES.COMPLETED],
  COMPLETED: [],
});

const SERVICE_QUEUE_NUMBER_SQL = `
  INSERT INTO queue_counters (service_id, queue_date, next_number)
  VALUES ($1, $2, 2)
  ON CONFLICT (service_id, queue_date)
  DO UPDATE SET next_number = queue_counters.next_number + 1
  RETURNING next_number - 1 AS queue_number
`;

const DOCTOR_QUEUE_NUMBER_SQL = `
  INSERT INTO queue_counters (doctor_id, queue_date, last_number)
  VALUES ($1, $2, 1)
  ON CONFLICT (doctor_id, queue_date)
  DO UPDATE SET last_number = queue_counters.last_number + 1
  RETURNING last_number AS queue_number
`;

module.exports.QUEUE_STATUSES = QUEUE_STATUSES;

module.exports.validateQueueStatusTransition = function validateQueueStatusTransition(
  currentStatus,
  nextStatus,
) {
  const allowedNextStatuses = QUEUE_TRANSITIONS[currentStatus];
  if (!allowedNextStatuses) {
    throw new RangeError(`Unknown queue status: ${currentStatus}`);
  }
  if (!Object.values(QUEUE_STATUSES).includes(nextStatus)) {
    throw new RangeError(`Unknown queue status: ${nextStatus}`);
  }
  if (!allowedNextStatuses.includes(nextStatus)) {
    throw new RangeError(`Invalid queue transition: ${currentStatus} -> ${nextStatus}`);
  }
  return true;
};

module.exports.issueQueueTicket = async function issueQueueTicket(client, appointment) {
  if (!client || typeof client.query !== 'function') {
    throw new TypeError('A transaction client is required to issue a queue ticket');
  }
  if (!appointment || (!appointment.appointment_id && !appointment.appointmentId)) {
    throw new TypeError('An appointment id is required to issue a queue ticket');
  }
  const appointmentId = appointment.appointment_id ?? appointment.appointmentId;
  const serviceId = appointment.service_id ?? appointment.serviceId;
  const doctorId = appointment.doctor_id ?? appointment.doctorId;

  const existing = await client.query('SELECT * FROM queue_tickets WHERE appointment_id = $1', [
    appointmentId,
  ]);
  if (existing.rows[0]) return existing.rows[0];

  const appointmentDate = appointment.appointment_date ?? appointment.appointmentDate;
  const { rows: dateRows } = appointmentDate
    ? await client.query('SELECT $1::date AS queue_date', [appointmentDate])
    : await client.query(
        "SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date AS queue_date",
      );
  const queueDate = dateRows[0].queue_date;
  const doctorScoped = serviceId === undefined || serviceId === null;
  if (doctorScoped && !doctorId) {
    throw new TypeError('A service id or doctor id is required to issue a queue ticket');
  }
  if (!doctorScoped && !serviceId) {
    throw new TypeError('A service id is required for the shared service-scoped queue');
  }

  const scopeId = doctorScoped ? doctorId : serviceId;
  const counterSql = doctorScoped ? DOCTOR_QUEUE_NUMBER_SQL : SERVICE_QUEUE_NUMBER_SQL;
  const { rows: counterRows } = await client.query(counterSql, [scopeId, queueDate]);
  const queueNumber = counterRows[0].queue_number;

  const insertSql = doctorScoped
    ? `INSERT INTO queue_tickets
        (appointment_id, doctor_id, queue_date, queue_number, status, checked_in_at)
       VALUES ($1, $2, $3, $4, 'WAITING', CURRENT_TIMESTAMP)
       ON CONFLICT (appointment_id) DO NOTHING
       RETURNING *`
    : `INSERT INTO queue_tickets
        (appointment_id, service_id, queue_date, queue_number, status)
       VALUES ($1, $2, $3, $4, 'WAITING')
       ON CONFLICT (appointment_id) DO NOTHING
       RETURNING *`;
  const { rows: insertedRows } = await client.query(insertSql, [
    appointmentId,
    scopeId,
    queueDate,
    queueNumber,
  ]);
  if (insertedRows[0]) return insertedRows[0];

  const { rows: duplicateRows } = await client.query(
    'SELECT * FROM queue_tickets WHERE appointment_id = $1',
    [appointmentId],
  );
  if (!duplicateRows[0]) {
    throw new Error('Queue ticket was not created and no existing ticket was found');
  }
  return duplicateRows[0];
};

// The caller holds the appointment row lock. Existing bookings without a
// ticket remain unchanged until the team agrees on a legacy issuance policy.
module.exports.moveQueueTicket = async function moveQueueTicket(
  client,
  { appointmentId, serviceId, appointmentDate },
) {
  const {
    rows: [ticket],
  } = await client.query(
    `SELECT ticket_id, service_id, status, checked_in_at, queue_date::text
     FROM queue_tickets WHERE appointment_id = $1`,
    [appointmentId],
  );
  if (!ticket || ticket.queue_date === appointmentDate) return;
  if (ticket.service_id !== serviceId || ticket.status !== 'WAITING' || ticket.checked_in_at) {
    throw createError(409, 'The queue ticket cannot be moved for this appointment.');
  }
  const {
    rows: [number],
  } = await client.query(SERVICE_QUEUE_NUMBER_SQL, [serviceId, appointmentDate]);
  await client.query(
    'UPDATE queue_tickets SET queue_date = $2, queue_number = $3 WHERE ticket_id = $1',
    [ticket.ticket_id, appointmentDate, number.queue_number],
  );
};

module.exports.getMyQueue = async function getMyQueue(patientId) {
  const patientIdValue = Number(patientId);
  if (!Number.isSafeInteger(patientIdValue) || patientIdValue < 1) {
    throw new TypeError('A valid patient id is required');
  }

  try {
    const { rows } = await pool.query(
      `SELECT
       ticket.ticket_id,
       ticket.appointment_id,
       ticket.service_id,
       service.name AS service_name,
       ticket.queue_date::text AS queue_date,
       ticket.queue_number,
       ticket.status,
       ticket.room_number,
       ticket.checked_in_at,
       ticket.called_at,
       ticket.completed_at,
       (
         SELECT COUNT(*)::integer
         FROM queue_tickets AS ahead
           JOIN appointments AS ahead_appointment
             ON ahead_appointment.appointment_id = ahead.appointment_id
         WHERE ahead.service_id = ticket.service_id
           AND ahead.queue_date = ticket.queue_date
           AND ahead.queue_number < ticket.queue_number
           AND ahead.status IN ('WAITING', 'CALLED')
           AND ahead_appointment.status IN ('CHECKED_IN', 'COMPLETED')
       ) AS tickets_ahead,
       service.duration_minutes AS service_duration_minutes
     FROM queue_tickets AS ticket
     JOIN appointments AS appointment
       ON appointment.appointment_id = ticket.appointment_id
     JOIN services AS service
       ON service.service_id = ticket.service_id
     WHERE appointment.user_id = $1
       AND (ticket.queue_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date
            OR (ticket.status = 'CALLED' AND ticket.room_number IS NOT NULL))
       AND appointment.appointment_date = ticket.queue_date
       AND appointment.service_id = ticket.service_id
       AND appointment.status IN ('CHECKED_IN', 'COMPLETED')
     ORDER BY (ticket.status = 'CALLED') DESC, (appointment.status = 'CHECKED_IN') DESC, appointment.appointment_time, ticket.ticket_id
     LIMIT 1`,
      [patientIdValue],
    );
    if (!rows[0]) return null;
    return await formatQueueResult(rows[0], false);
  } catch (error) {
    if (!['42703', '42P01'].includes(error.code)) throw error;
  }

  const { rows } = await pool.query(
    `SELECT
       ticket.ticket_id,
       ticket.appointment_id,
       ticket.doctor_id AS service_id,
       'General Consultation' AS service_name,
       ticket.queue_date::text AS queue_date,
       ticket.queue_number,
       CASE WHEN ticket.status = 'IN_CONSULTATION' THEN 'CALLED' ELSE ticket.status END AS status,
       ticket.checked_in_at,
       NULL::TIMESTAMPTZ AS called_at,
       NULL::TIMESTAMPTZ AS completed_at,
       (
         SELECT COUNT(*)::integer
         FROM queue_tickets AS ahead
         JOIN appointments AS ahead_appointment
           ON ahead_appointment.appointment_id = ahead.appointment_id
         WHERE ahead.doctor_id = ticket.doctor_id
           AND ahead.queue_date = ticket.queue_date
           AND ahead.queue_number < ticket.queue_number
           AND ahead.status IN ('WAITING', 'CALLED', 'IN_CONSULTATION')
           AND ahead_appointment.status IN ('CHECKED_IN', 'COMPLETED')
       ) AS tickets_ahead,
       NULL::INTEGER AS service_duration_minutes
     FROM queue_tickets AS ticket
     JOIN appointments AS appointment
       ON appointment.appointment_id = ticket.appointment_id
     WHERE appointment.user_id = $1
       AND ticket.queue_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date
       AND appointment.status IN ('CHECKED_IN', 'COMPLETED')
     ORDER BY ticket.queue_number DESC
     LIMIT 1`,
    [patientIdValue],
  );
  if (!rows[0]) return null;
  return await formatQueueResult(rows[0], true);
};

async function formatQueueResult(ticket, doctorScoped) {
  const callingQuery = doctorScoped
    ? `SELECT queue_number
       FROM queue_tickets
       WHERE doctor_id = $1 AND queue_date = $2
         AND status IN ('CALLED', 'IN_CONSULTATION')
       ORDER BY queue_number DESC LIMIT 1`
    : `SELECT queue_number
       FROM queue_tickets
       WHERE service_id = $1 AND queue_date = $2 AND status = 'CALLED'
       ORDER BY called_at DESC, queue_number DESC LIMIT 1`;
  const { rows: callingRows } = await pool.query(callingQuery, [
    ticket.service_id,
    ticket.queue_date,
  ]);

  const ticketsAhead = Number(ticket.tickets_ahead);
  const serviceDuration = Number(ticket.service_duration_minutes);
  return {
    ticketId: ticket.ticket_id,
    appointmentId: ticket.appointment_id,
    serviceId: ticket.service_id,
    serviceName: ticket.service_name,
    queueDate: ticket.queue_date,
    queueNumber: ticket.queue_number,
    status: ticket.status,
    roomNumber: ticket.status === 'CALLED' ? (ticket.room_number ?? null) : null,
    checkedInAt: ticket.checked_in_at,
    calledAt: ticket.called_at,
    completedAt: ticket.completed_at,
    nowCalling: callingRows[0] ? callingRows[0].queue_number : null,
    ticketsAhead,
    estimatedWaitMinutes:
      ticket.status === 'WAITING' && Number.isFinite(serviceDuration) && serviceDuration > 0
        ? ticketsAhead * serviceDuration
        : null,
  };
}
