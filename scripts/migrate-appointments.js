'use strict';

const fs = require('fs');
const path = require('path');
const pool = require('../src/models/db');

async function migrateAppointments() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const schema = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
  const marker = '-- QNext F02: Appointment Booking and Management (Member 2).';
  const start = schema.indexOf(marker);
  const endMarker = '-- End QNext F02 appointment migration.';
  const end = schema.indexOf(endMarker, start);
  if (start < 0 || end < 0)
    throw new Error('Appointment migration section is missing from schema.sql.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Only the appointment section runs; no development tables are reset.
    await client.query(schema.slice(start, end + endMarker.length));
    const legacy = await client.query(
      'SELECT appointment_id FROM appointments WHERE legacy_catalog_unverified ORDER BY appointment_id',
    );
    await client.query('COMMIT');
    console.log('Appointment migration applied; existing records preserved.');
    if (legacy.rows.length > 0) {
      console.log(
        `Preserved unverified legacy history: appointment IDs ${legacy.rows.map((row) => row.appointment_id).join(', ')}. No catalog records or durations were invented.`,
      );
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

migrateAppointments()
  .catch((error) => {
    console.error(`Appointment migration failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
