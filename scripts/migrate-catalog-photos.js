// Add optional catalog photo storage. Never reset clinic data.
const fs = require('node:fs');
const path = require('node:path');
const pool = require('../src/models/db');
async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, '../schema.sql'), 'utf8');
  const start = sql.indexOf('-- QNext catalog photos:');
  const end = sql.indexOf('-- End QNext catalog photos.', start);
  if (start < 0 || end < 0) throw Error('Photo migration boundaries missing.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query(sql.slice(start, end));
    await client.query('COMMIT');
    console.log('Doctor/service photo tables ready; existing records preserved.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
if (require.main === module)
  migrate()
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
module.exports = migrate;
