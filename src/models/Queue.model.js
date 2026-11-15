const pool = require('./db');

const QUEUE_NUMBER_SQL = `
  INSERT INTO queue_counters (service_id, queue_date, next_number)
  VALUES ($1, $2, 2)
  ON CONFLICT (service_id, queue_date)
  DO UPDATE SET next_number = queue_counters.next_number + 1
  RETURNING next_number - 1 AS queue_number
`;

module.exports.issueQueueTicket = async function issueQueueTicket(client, appointment) {
  if (!client || typeof client.query !== 'function') {
    throw new TypeError('A transaction client is required to issue a queue ticket');
  }
  if (
    !appointment ||
    !appointment.appointment_id ||
    !appointment.service_id ||
    !appointment.doctor_id
  ) {
    throw new TypeError(
      'An appointment id, service id and doctor id are required to issue a queue ticket',
    );
  }

  const existing = await client.query('SELECT * FROM queue_tickets WHERE appointment_id = $1', [
    appointment.appointment_id,
  ]);
  if (existing.rows[0]) return existing.rows[0];

  const { rows: dateRows } = await client.query(
    "SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date AS queue_date",
  );
  const queueDate = dateRows[0].queue_date;
  const { rows: counterRows } = await client.query(QUEUE_NUMBER_SQL, [
    appointment.service_id,
    queueDate,
  ]);
  const queueNumber = counterRows[0].queue_number;

  const { rows: insertedRows } = await client.query(
    `INSERT INTO queue_tickets
      (appointment_id, service_id, queue_date, queue_number, doctor_id, status, checked_in_at)
     VALUES ($1, $2, $3, $4, $5, 'WAITING', CURRENT_TIMESTAMP)
     ON CONFLICT (appointment_id) DO NOTHING
     RETURNING *`,
    [
      appointment.appointment_id,
      appointment.service_id,
      queueDate,
      queueNumber,
      appointment.doctor_id,
    ],
  );
  if (insertedRows[0]) return insertedRows[0];

  const { rows: duplicateRows } = await client.query(
    'SELECT * FROM queue_tickets WHERE appointment_id = $1',
    [appointment.appointment_id],
  );
  if (!duplicateRows[0]) {
    throw new Error('Queue ticket was not created and no existing ticket was found');
  }
  return duplicateRows[0];
};

module.exports.getMyQueue = async function getMyQueue(patientId) {
  const { rows } = await pool.query(
    `SELECT
       ticket.ticket_id,
       ticket.appointment_id,
       ticket.service_id,
       ticket.doctor_id,
       COALESCE(service.name, 'Service #' || ticket.service_id::text) AS service_name,
       ticket.queue_date::text AS queue_date,
       ticket.queue_number,
       ticket.status,
       ticket.checked_in_at,
       ticket.called_at,
       ticket.completed_at,
       (
         SELECT COUNT(*)::integer
         FROM queue_tickets AS ahead
         WHERE ahead.service_id = ticket.service_id
           AND ahead.queue_date = ticket.queue_date
           AND ahead.queue_number < ticket.queue_number
           AND ahead.status IN ('WAITING', 'CALLED', 'IN_CONSULTATION')
       ) AS tickets_ahead,
       service.duration_minutes AS service_duration_minutes
     FROM queue_tickets AS ticket
     JOIN appointments AS appointment
       ON appointment.appointment_id = ticket.appointment_id
     LEFT JOIN services AS service
       ON service.service_id = ticket.service_id
     WHERE appointment.user_id = $1
       AND ticket.queue_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date
     ORDER BY (ticket.status <> 'COMPLETED') DESC, ticket.checked_in_at DESC, ticket.ticket_id DESC
     LIMIT 1`,
    [patientId],
  );

  const ticket = rows[0];
  if (!ticket) return null;

  const { rows: callingRows } = await pool.query(
    `SELECT queue_number
     FROM queue_tickets
     WHERE service_id = $1
       AND queue_date = $2
       AND status = 'CALLED'
     ORDER BY called_at DESC, queue_number DESC
     LIMIT 1`,
    [ticket.service_id, ticket.queue_date],
  );

  const ticketsAhead = Number(ticket.tickets_ahead);
  const serviceDuration = Number(ticket.service_duration_minutes);
  return {
    ticketId: ticket.ticket_id,
    appointmentId: ticket.appointment_id,
    serviceId: ticket.service_id,
    doctorId: ticket.doctor_id,
    serviceName: ticket.service_name,
    queueDate: ticket.queue_date,
    queueNumber: ticket.queue_number,
    status: ticket.status,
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
};
