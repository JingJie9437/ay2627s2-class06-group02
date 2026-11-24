'use strict';

const fs = require('fs');
const path = require('path');
const pool = require('../src/models/db');

async function migrate() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const schema = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
  const start = schema.indexOf('-- QNext booking wizard: optional doctor gender.');
  const end = schema.indexOf('-- End QNext booking wizard doctor upgrade.', start);
  if (start < 0 || end < 0) throw new Error('Doctor upgrade section is missing.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query(schema.slice(start, end));
    await client.query('COMMIT');
    console.log('Optional doctor gender added. Existing accounts and appointments preserved.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

migrate()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
