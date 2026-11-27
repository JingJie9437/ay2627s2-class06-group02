'use strict';

const fs = require('fs');
const path = require('path');
const pool = require('../src/models/db');

async function migrateAuth() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const schema = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
  const startMarker = '-- QNext F12: Upgrade legacy authentication columns';
  const endMarker = '-- End QNext F12 authentication upgrade.';
  const start = schema.indexOf(startMarker);
  const end = schema.indexOf(endMarker, start);
  if (start < 0 || end < 0) throw new Error('Authentication upgrade section is missing.');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query(schema.slice(start, end + endMarker.length));
    await client.query('COMMIT');
    console.log('Authentication columns upgraded. Existing accounts and passwords preserved.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

migrateAuth()
  .catch((error) => {
    console.error(`Authentication upgrade failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
