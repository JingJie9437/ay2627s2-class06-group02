const { PGlite } = require('@electric-sql/pglite');
const sampleAppointments = require('./sample-appointments.cjs');

const singaporeToday = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date";

async function createDemoDatabase() {
  const db = new PGlite();
  try {
    // Only the columns the demo reads, following the booking and clinic branch names.
    await db.exec(`
      CREATE TABLE "User" ("id" integer PRIMARY KEY, "fullName" text NOT NULL);
      CREATE TABLE doctors (doctor_id integer PRIMARY KEY, name text NOT NULL);
      CREATE TABLE services (service_id integer PRIMARY KEY, name text NOT NULL);
      CREATE TABLE appointments (
        appointment_id integer PRIMARY KEY,
        user_id integer NOT NULL REFERENCES "User" ("id"),
        doctor_id integer NOT NULL REFERENCES doctors (doctor_id),
        service_id integer NOT NULL REFERENCES services (service_id),
        appointment_date date NOT NULL,
        appointment_time time NOT NULL,
        status text NOT NULL DEFAULT 'BOOKED'
          CHECK (status IN ('BOOKED', 'CHECKED_IN', 'CANCELLED', 'COMPLETED'))
      );
      CREATE TABLE queue_counters (
        service_id integer NOT NULL REFERENCES services (service_id),
        queue_date date NOT NULL,
        next_number integer NOT NULL,
        PRIMARY KEY (service_id, queue_date)
      );
      CREATE TABLE queue_tickets (
        ticket_id serial PRIMARY KEY,
        appointment_id integer NOT NULL UNIQUE REFERENCES appointments (appointment_id),
        service_id integer NOT NULL REFERENCES services (service_id),
        queue_date date NOT NULL,
        queue_number integer NOT NULL,
        status text NOT NULL DEFAULT 'WAITING',
        checked_in_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (service_id, queue_date, queue_number)
      );
    `);

    const doctors = [...new Set(sampleAppointments.map((row) => row.doctor))];
    const services = [...new Set(sampleAppointments.map((row) => row.service))];
    for (const [index, name] of doctors.entries()) {
      await db.query('INSERT INTO doctors (doctor_id, name) VALUES ($1, $2)', [index + 1, name]);
    }
    for (const [index, name] of services.entries()) {
      await db.query('INSERT INTO services (service_id, name) VALUES ($1, $2)', [index + 1, name]);
    }
    for (const { id, patient, doctor, service, time } of sampleAppointments) {
      await db.query('INSERT INTO "User" ("id", "fullName") VALUES ($1, $2)', [id, patient]);
      await db.query(
        `INSERT INTO appointments
          (appointment_id, user_id, doctor_id, service_id, appointment_date, appointment_time)
         VALUES ($1, $1, $2, $3, ${singaporeToday}, $4)`,
        [id, doctors.indexOf(doctor) + 1, services.indexOf(service) + 1, time],
      );
    }
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}

async function listTodayAppointments(db) {
  const { rows } = await db.query(`
    SELECT a.appointment_id AS id, u."fullName" AS patient, d.name AS doctor,
           s.name AS service, left(a.appointment_time::text, 5) AS time, q.queue_number,
           q.status AS queue_status
    FROM appointments a
    JOIN "User" u ON u."id" = a.user_id
    JOIN doctors d ON d.doctor_id = a.doctor_id
    JOIN services s ON s.service_id = a.service_id
    LEFT JOIN queue_tickets q ON q.appointment_id = a.appointment_id
    WHERE a.appointment_date = ${singaporeToday} AND a.status IN ('BOOKED', 'CHECKED_IN', 'COMPLETED')
    ORDER BY a.appointment_time, a.appointment_id
  `);
  return rows.map(({ queue_number, queue_status, ...appointment }) =>
    queue_number === null
      ? appointment
      : { ...appointment, queue: formatQueueNumber(queue_number), queueStatus: queue_status },
  );
}

function formatQueueNumber(number) {
  return `Q-${String(number).padStart(3, '0')}`;
}

async function checkInAppointment(db, id) {
  return db.transaction(async (tx) => {
    const {
      rows: [appointment],
    } = await tx.query(
      `SELECT service_id, appointment_date::text AS queue_date, status
       FROM appointments WHERE appointment_id = $1 AND appointment_date = ${singaporeToday}
       FOR UPDATE`,
      [id],
    );
    if (!appointment) return { status: 404, error: 'Appointment not found for today.' };
    if (!['BOOKED', 'CHECKED_IN'].includes(appointment.status))
      return { status: 409, error: 'Only booked appointments can be checked in.' };

    const {
      rows: [existing],
    } = await tx.query(
      'SELECT queue_number, service_id, queue_date::text FROM queue_tickets WHERE appointment_id = $1',
      [id],
    );
    const isCheckedIn = appointment.status === 'CHECKED_IN';
    if (
      isCheckedIn &&
      existing?.service_id === appointment.service_id &&
      existing.queue_date === appointment.queue_date
    ) {
      return { status: 200, queue: formatQueueNumber(existing.queue_number) };
    }
    if (isCheckedIn || existing) {
      return { status: 409, error: 'The appointment status and queue ticket do not match.' };
    }

    // Use the queue team's per-service, per-day numbering contract in this demo.
    const {
      rows: [counter],
    } = await tx.query(
      `INSERT INTO queue_counters (service_id, queue_date, next_number)
       VALUES ($1, $2, 2)
       ON CONFLICT (service_id, queue_date)
       DO UPDATE SET next_number = queue_counters.next_number + 1
       RETURNING next_number - 1 AS queue_number`,
      [appointment.service_id, appointment.queue_date],
    );
    await tx.query(
      `INSERT INTO queue_tickets (appointment_id, service_id, queue_date, queue_number)
       VALUES ($1, $2, $3, $4)`,
      [id, appointment.service_id, appointment.queue_date, counter.queue_number],
    );
    await tx.query("UPDATE appointments SET status = 'CHECKED_IN' WHERE appointment_id = $1", [id]);
    return { status: 201, queue: formatQueueNumber(counter.queue_number) };
  });
}

async function advanceQueue(db, appointmentId, action) {
  return db.transaction(async (tx) => {
    const { rows: [ticket] } = await tx.query(
      `SELECT q.service_id, q.status, a.status AS visit_status
       FROM queue_tickets q JOIN appointments a USING (appointment_id, service_id)
       JOIN queue_counters c USING (service_id, queue_date)
       WHERE q.appointment_id = $1 AND q.queue_date = ${singaporeToday}
         AND a.appointment_date = q.queue_date FOR UPDATE OF c, q, a`,
      [appointmentId],
    );
    if (!ticket) return { status: 404, error: 'No ticket for this appointment today.' };
    const queueStatus = action === 'call-next' ? 'CALLED' : 'COMPLETED';
    if (ticket.status === queueStatus) return { status: 200, queueStatus };
    if (ticket.visit_status !== 'CHECKED_IN')
      return { status: 409, error: 'The appointment is no longer checked in.' };
    if (action === 'call-next') {
      const { rows: [first] } = await tx.query(
        `SELECT appointment_id, status FROM queue_tickets
         WHERE service_id = $1 AND queue_date = ${singaporeToday} AND status IN ('CALLED', 'WAITING')
         ORDER BY (status = 'CALLED') DESC, queue_number LIMIT 1`,
        [ticket.service_id],
      );
      if (first?.status === 'CALLED')
        return { status: 409, error: 'Complete the current patient before calling another.' };
      if (first?.appointment_id !== appointmentId)
        return { status: 409, error: 'Call the first waiting ticket for this service.' };
    } else {
      if (ticket.status !== 'CALLED') return { status: 409, error: 'Call this patient first.' };
      await tx.query("UPDATE appointments SET status = 'COMPLETED' WHERE appointment_id = $1", [appointmentId]);
    }
    await tx.query('UPDATE queue_tickets SET status = $2 WHERE appointment_id = $1', [appointmentId, queueStatus]);
    return { status: 200, queueStatus };
  });
}

module.exports = { createDemoDatabase, listTodayAppointments, checkInAppointment, advanceQueue };
