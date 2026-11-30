'use strict';
const fs = require('fs');
const path = require('path');
const pool = require('../src/models/db');
(async () => {
  const schema = fs.readFileSync(path.join(__dirname, '../schema.sql'), 'utf8');
  const start = schema.indexOf('-- QNext appointment change history upgrade.');
  const end = schema.indexOf('-- End QNext appointment change history upgrade.', start);
  if (start < 0 || end < 0) throw Error('Appointment history migration is missing.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query(schema.slice(start, end));
    await client.query('COMMIT');
    console.log(
      'Appointment history schema ready; existing accounts and appointment history preserved.',
    );
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
})()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
