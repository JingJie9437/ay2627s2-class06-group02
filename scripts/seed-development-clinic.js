'use strict';

const pool = require('../src/models/db');

const CLINIC = [
  {
    service: 'Health Screening',
    description: 'Routine health screening consultation.',
    duration: 45,
    doctor: 'Dr. Maya Tan',
    gender: 'Female',
    specialisation: 'Preventive Care',
  },
  {
    service: 'Vaccination',
    description: 'Vaccination consultation and administration.',
    duration: 15,
    doctor: 'Dr. Daniel Lee',
    gender: 'Male',
    specialisation: 'General Practice',
  },
  {
    service: 'Dermatology Consultation',
    description: 'Consultation for skin concerns.',
    duration: 30,
    doctor: 'Dr. Sarah Wong',
    gender: 'Female',
    specialisation: 'Dermatology',
  },
];

async function seedDevelopmentClinic() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const target = new URL(process.env.DATABASE_URL);
  if (
    process.env.NODE_ENV === 'production' ||
    !['localhost', '127.0.0.1', '::1', '[::1]'].includes(target.hostname)
  ) {
    throw new Error('Development clinic setup is restricted to a local development database.');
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
      throw new Error('Could not allocate a fresh catalogue ID.');
    }

    const date = (
      await client.query(
        "SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date::text AS date",
      )
    ).rows[0].date;
    const results = [];
    for (const entry of CLINIC) {
      let service = (await client.query('SELECT * FROM services WHERE name = $1', [entry.service]))
        .rows[0];
      if (!service) {
        const id = await nextUnusedId('services', 'service_id', 'service_id');
        service = (
          await client.query(
            'INSERT INTO services (service_id, name, description, duration_minutes) VALUES ($1, $2, $3, $4) RETURNING *',
            [id, entry.service, entry.description, entry.duration],
          )
        ).rows[0];
      }
      if (!service.is_active || service.duration_minutes !== entry.duration) {
        throw new Error('An existing service differs; it will not be overwritten.');
      }
      const matches = (await client.query('SELECT * FROM doctors WHERE name = $1', [entry.doctor]))
        .rows;
      if (matches.length > 1) throw new Error('Duplicate doctor names require review.');
      let doctor = matches[0];
      if (!doctor) {
        const id = await nextUnusedId('doctors', 'doctor_id', 'doctor_id');
        doctor = (
          await client.query(
            'INSERT INTO doctors (doctor_id, name, specialisation, gender) VALUES ($1, $2, $3, $4) RETURNING *',
            [id, entry.doctor, entry.specialisation, entry.gender],
          )
        ).rows[0];
      }
      if (!doctor.is_active || doctor.specialisation !== entry.specialisation) {
        throw new Error('An existing doctor differs; it will not be overwritten.');
      }
      await client.query('SELECT doctor_id FROM doctors WHERE doctor_id = $1 FOR UPDATE', [
        doctor.doctor_id,
      ]);
      await client.query(
        'INSERT INTO doctor_services (doctor_id, service_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [doctor.doctor_id, service.service_id],
      );
      const existing = (
        await client.query(
          'SELECT start_time::text, end_time::text FROM doctor_schedules WHERE doctor_id = $1 AND date = $2::date',
          [doctor.doctor_id, date],
        )
      ).rows;
      if (existing.length === 0) {
        await client.query(
          "INSERT INTO doctor_schedules (doctor_id, date, start_time, end_time) VALUES ($1, $2::date, '09:00', '18:00')",
          [doctor.doctor_id, date],
        );
      } else if (
        existing.length !== 1 ||
        existing[0].start_time !== '09:00:00' ||
        existing[0].end_time !== '18:00:00'
      ) {
        throw new Error('Existing working hours differ; they will not be overwritten.');
      }
      results.push({
        service: service.name,
        doctor: doctor.name,
        date,
        hours: '09:00–18:00 Asia/Singapore',
      });
    }
    await client.query('COMMIT');
    console.log(JSON.stringify({ clinic: results, accountsAndAppointmentsChanged: false }));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

seedDevelopmentClinic()
  .catch((error) => {
    console.error(`Development clinic setup failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
