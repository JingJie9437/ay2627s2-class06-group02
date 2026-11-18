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
        status text NOT NULL DEFAULT 'BOOKED' CHECK (status IN ('BOOKED', 'CANCELLED', 'COMPLETED'))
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

async function listBookedAppointments(db) {
  const { rows } = await db.query(`
    SELECT a.appointment_id AS id, u."fullName" AS patient, d.name AS doctor,
           s.name AS service, left(a.appointment_time::text, 5) AS time
    FROM appointments a
    JOIN "User" u ON u."id" = a.user_id
    JOIN doctors d ON d.doctor_id = a.doctor_id
    JOIN services s ON s.service_id = a.service_id
    WHERE a.appointment_date = ${singaporeToday} AND a.status = 'BOOKED'
    ORDER BY a.appointment_time, a.appointment_id
  `);
  return rows;
}

module.exports = { createDemoDatabase, listBookedAppointments };
