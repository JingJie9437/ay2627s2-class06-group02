'use strict';

const pool = require('../src/models/db');

const SERVICE_NAME = 'Demo General Consultation';
const DOCTOR_NAME = 'Dr. Demo Lim';

async function seedDevelopmentClinic() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const target = new URL(process.env.DATABASE_URL);
  if (
    process.env.NODE_ENV === 'production' ||
    !['localhost', '127.0.0.1', '::1', '[::1]'].includes(target.hostname)
  ) {
    throw new Error('Demo clinic setup is restricted to a local development database.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query('SELECT pg_advisory_xact_lock(71629405)');

    // Old prototype appointment IDs must never acquire invented catalogue data.
    async function nextUnusedId(table, column, appointmentColumn) {
      for (let attempt = 0; attempt < 10000; attempt += 1) {
        const id = (
          await client.query('SELECT nextval(pg_get_serial_sequence($1, $2))::int AS id', [
            table,
            column,
          ])
        ).rows[0].id;
        const used = await client.query(
          `SELECT EXISTS (
             SELECT 1 FROM ${table} WHERE ${column} = $1
             UNION ALL
             SELECT 1 FROM appointments WHERE ${appointmentColumn} = $1
           ) AS used`,
          [id],
        );
        if (!used.rows[0].used) return id;
      }
      throw new Error('Could not allocate a fresh demo catalogue ID.');
    }

    let service = (await client.query('SELECT * FROM services WHERE name = $1', [SERVICE_NAME]))
      .rows[0];
    if (!service) {
      const id = await nextUnusedId('services', 'service_id', 'service_id');
      service = (
        await client.query(
          `INSERT INTO services (service_id, name, description, duration_minutes)
           VALUES ($1, $2, $3, 30) RETURNING *`,
          [id, SERVICE_NAME, 'Synthetic local development data for QNext booking.'],
        )
      ).rows[0];
    }
    if (!service.is_active || service.duration_minutes !== 30) {
      throw new Error('The existing demo service was changed; it will not be overwritten.');
    }

    const matches = (await client.query('SELECT * FROM doctors WHERE name = $1', [DOCTOR_NAME]))
      .rows;
    if (matches.length > 1) throw new Error('Duplicate demo doctors require review.');
    let doctor = matches[0];
    if (!doctor) {
      const id = await nextUnusedId('doctors', 'doctor_id', 'doctor_id');
      doctor = (
        await client.query(
          `INSERT INTO doctors (doctor_id, name, specialisation)
           VALUES ($1, $2, 'General Practice') RETURNING *`,
          [id, DOCTOR_NAME],
        )
      ).rows[0];
    }
    if (!doctor.is_active || doctor.specialisation !== 'General Practice') {
      throw new Error('The existing demo doctor was changed; it will not be overwritten.');
    }

    // Match booking's doctor-first lock order when creating working periods.
    await client.query('SELECT doctor_id FROM doctors WHERE doctor_id = $1 FOR UPDATE', [
      doctor.doctor_id,
    ]);
    await client.query(
      'INSERT INTO doctor_services (doctor_id, service_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [doctor.doctor_id, service.service_id],
    );
    const dates = (
      await client.query(
        `SELECT ((clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date + day)::text AS date
         FROM generate_series(0, 29) AS day`,
      )
    ).rows.map((row) => row.date);
    let addedSchedules = 0;
    for (const date of dates) {
      const existing = await client.query(
        'SELECT start_time::text, end_time::text FROM doctor_schedules WHERE doctor_id = $1 AND date = $2::date',
        [doctor.doctor_id, date],
      );
      if (existing.rows.length > 0) {
        if (
          !existing.rows.some((row) => row.start_time === '09:00:00' && row.end_time === '17:00:00')
        ) {
          throw new Error('Existing demo working hours differ; they will not be overwritten.');
        }
        continue;
      }
      await client.query(
        `INSERT INTO doctor_schedules (doctor_id, date, start_time, end_time)
         VALUES ($1, $2::date, '09:00', '17:00')`,
        [doctor.doctor_id, date],
      );
      addedSchedules += 1;
    }

    await client.query('COMMIT');
    console.log(
      JSON.stringify({
        service: { id: service.service_id, name: service.name, durationMinutes: 30 },
        doctor: { id: doctor.doctor_id, name: doctor.name },
        workingHours: '09:00–17:00 Asia/Singapore',
        dates: { from: dates[0], to: dates[dates.length - 1] },
        addedSchedules,
        accountsAndAppointmentsChanged: false,
      }),
    );
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

seedDevelopmentClinic()
  .catch((error) => {
    console.error(`Demo clinic setup failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
