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
        room text NOT NULL,
        appointment_time time NOT NULL,
        status text NOT NULL DEFAULT 'BOOKED'
          CHECK (status IN ('BOOKED', 'CHECKED_IN', 'CANCELLED', 'COMPLETED'))
      );
      CREATE TABLE queue_counters (
        room text NOT NULL,
        queue_date date NOT NULL,
        next_number integer NOT NULL,
        PRIMARY KEY (room, queue_date)
      );
      CREATE TABLE queue_tickets (
        ticket_id serial PRIMARY KEY,
        appointment_id integer NOT NULL UNIQUE REFERENCES appointments (appointment_id),
        service_id integer NOT NULL REFERENCES services (service_id),
        queue_date date NOT NULL,
        room text NOT NULL,
        queue_number integer NOT NULL,
        status text NOT NULL DEFAULT 'WAITING',
        checked_in_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (room, queue_date, queue_number)
      );
    `);

    await resetDemoData(db);
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}

async function resetDemoData(db) {
  return db.transaction(async (tx) => {
    await tx.exec('TRUNCATE queue_tickets, queue_counters, appointments, doctors, services, "User" RESTART IDENTITY');
    const doctors = new Map(sampleAppointments.map((row) => [row.doctorId, row.doctor]));
    const services = [...new Set(sampleAppointments.map((row) => row.service))];
    for (const [id, name] of doctors) {
      await tx.query('INSERT INTO doctors (doctor_id, name) VALUES ($1, $2)', [id, name]);
    }
    for (const [index, name] of services.entries()) {
      await tx.query('INSERT INTO services (service_id, name) VALUES ($1, $2)', [index + 1, name]);
    }
    for (const { id, patient, doctorId, service, time, room } of sampleAppointments) {
      await tx.query('INSERT INTO "User" ("id", "fullName") VALUES ($1, $2)', [id, patient]);
      await tx.query(
        `INSERT INTO appointments
          (appointment_id, user_id, doctor_id, service_id, appointment_date, appointment_time, room)
         VALUES ($1, $1, $2, $3, ${singaporeToday}, $4, $5)`,
        [id, doctorId, services.indexOf(service) + 1, time, room],
      );
    }
    return listTodayAppointments(tx);
  });
}

async function listTodayAppointments(db) {
  const { rows } = await db.query(`
    SELECT a.appointment_id AS id, u."fullName" AS patient, d.name AS doctor,
           d.doctor_id AS "doctorId", s.name AS service, left(a.appointment_time::text, 5) AS time, q.queue_number,
           COALESCE(q.room, a.room) AS room, q.status AS queue_status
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
      : { ...appointment, queue: formatQueueNumber(appointment.room, queue_number), queueStatus: queue_status },
  );
}

function formatQueueNumber(room, number) {
  return `${room}-${String(number).padStart(3, '0')}`;
}

async function checkInAppointment(db, id) {
  return db.transaction(async (tx) => {
    const {
      rows: [appointment],
    } = await tx.query(
      `SELECT room, service_id, appointment_date::text AS queue_date, status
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
      'SELECT room, queue_number, service_id, queue_date::text FROM queue_tickets WHERE appointment_id = $1',
      [id],
    );
    const isCheckedIn = appointment.status === 'CHECKED_IN';
    if (
      isCheckedIn &&
      existing?.service_id === appointment.service_id &&
      existing.queue_date === appointment.queue_date
    ) {
      return { status: 200, queue: formatQueueNumber(existing.room, existing.queue_number) };
    }
    if (isCheckedIn || existing) {
      return { status: 409, error: 'The appointment status and queue ticket do not match.' };
    }

    const {
      rows: [counter],
    } = await tx.query(
      `INSERT INTO queue_counters (room, queue_date, next_number)
       VALUES ($1, $2, 2)
       ON CONFLICT (room, queue_date)
       DO UPDATE SET next_number = queue_counters.next_number + 1
       RETURNING next_number - 1 AS queue_number`,
      [appointment.room, appointment.queue_date],
    );
    await tx.query(
      `INSERT INTO queue_tickets (appointment_id, service_id, queue_date, queue_number, room)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, appointment.service_id, appointment.queue_date, counter.queue_number, appointment.room],
    );
    await tx.query("UPDATE appointments SET status = 'CHECKED_IN' WHERE appointment_id = $1", [id]);
    return { status: 201, queue: formatQueueNumber(appointment.room, counter.queue_number) };
  });
}

async function advanceQueue(db, appointmentId, action) {
  return db.transaction(async (tx) => {
    const { rows: [ticket] } = await tx.query(
      `SELECT q.room, q.status, a.status AS visit_status
       FROM queue_tickets q JOIN appointments a USING (appointment_id, service_id)
       JOIN queue_counters c ON c.room = q.room AND c.queue_date = q.queue_date
       JOIN doctors d ON d.doctor_id = a.doctor_id
       WHERE q.appointment_id = $1 AND q.queue_date = ${singaporeToday}
         AND a.appointment_date = q.queue_date FOR UPDATE OF d, c, q, a`,
      [appointmentId],
    );
    if (!ticket) return { status: 404, error: 'No ticket for this appointment today.' };
    const queueStatus = action === 'call-next' ? 'CALLED' : 'COMPLETED';
    if (ticket.status === queueStatus) return { status: 200, queueStatus };
    if (ticket.visit_status !== 'CHECKED_IN')
      return { status: 409, error: 'The appointment is no longer checked in.' };
    if (action === 'call-next') {
      const { rows: [first] } = await tx.query(
        `SELECT q.appointment_id
         FROM queue_tickets q JOIN appointments a USING (appointment_id)
         WHERE q.room = $1 AND q.queue_date = ${singaporeToday} AND q.status = 'WAITING'
           AND NOT EXISTS (
             SELECT 1 FROM queue_tickets active JOIN appointments booked USING (appointment_id)
             WHERE active.status = 'CALLED' AND active.queue_date = q.queue_date
               AND (active.room = q.room OR booked.doctor_id = a.doctor_id)
           )
         ORDER BY q.queue_number LIMIT 1`,
        [ticket.room],
      );
      if (first?.appointment_id !== appointmentId)
        return { status: 409, error: 'Call the first waiting patient whose assigned doctor is free.' };
    } else {
      if (ticket.status !== 'CALLED') return { status: 409, error: 'Call this patient first.' };
      await tx.query("UPDATE appointments SET status = 'COMPLETED' WHERE appointment_id = $1", [appointmentId]);
    }
    await tx.query('UPDATE queue_tickets SET status = $2 WHERE appointment_id = $1', [appointmentId, queueStatus]);
    return { status: 200, queueStatus };
  });
}

module.exports = { createDemoDatabase, resetDemoData, listTodayAppointments, checkInAppointment, advanceQueue };
