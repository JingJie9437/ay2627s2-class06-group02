'use strict';
// Add queue/notification storage without resetting accounts, catalogues or history.
const fs = require('fs');
const path = require('path');
const pool = require('../src/models/db');
(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '../schema.sql'), 'utf8');
  const start = sql.indexOf('-- QNext F05-F08: Add service/day queues');
  const end = sql.indexOf('-- End QNext notification schema.', start);
  if (start < 0 || end < 0) throw Error('Integration migration boundaries missing.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout='5s'");
    for (const [table, column] of [
      ['queue_counters', 'service_id'],
      ['queue_tickets', 'service_id'],
    ]) {
      const exists = await client.query('SELECT to_regclass($1) AS name', [table]);
      if (exists.rows[0].name) {
        const match = await client.query(
          "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name=$2",
          [table, column],
        );
        if (!match.rowCount)
          throw Error('Legacy queue schema requires review; no automatic conversion attempted.');
      }
    }
    await client.query(sql.slice(start, end));
    await client.query('COMMIT');
    console.log('Queue/notification tables ready; existing data preserved. No tickets backfilled.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
})()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
