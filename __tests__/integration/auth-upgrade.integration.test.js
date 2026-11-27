const fs = require('fs');
const path = require('path');
const pool = require('../../src/models/db');

afterAll(() => pool.end());

test('legacy authentication upgrade enables ADMIN while preserving existing PATIENT and STAFF accounts', async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // A connection-local table isolates this regression from real users and other suites.
    await client.query(`CREATE TEMP TABLE users (
      user_id INTEGER PRIMARY KEY, role VARCHAR(10), password_hash TEXT,
      CONSTRAINT users_role_check CHECK (role IN ('PATIENT', 'STAFF'))
    ) ON COMMIT DROP`);
    await client.query(
      "INSERT INTO users VALUES (1, 'PATIENT', 'unchanged-patient'), (2, 'STAFF', 'unchanged-staff')",
    );
    const schema = fs.readFileSync(path.join(__dirname, '../../schema.sql'), 'utf8');
    const start = schema.indexOf('-- QNext F12: Upgrade legacy authentication columns');
    const end = schema.indexOf('-- End QNext F12 authentication upgrade.', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const upgrade = schema.slice(start, end);
    await client.query(upgrade);
    await client.query(upgrade);
    await client.query(
      "INSERT INTO users (user_id, role, password_hash) VALUES (3, 'ADMIN', 'new-admin')",
    );
    expect(
      (await client.query('SELECT user_id, role, password_hash FROM users ORDER BY user_id')).rows,
    ).toEqual([
      { user_id: 1, role: 'PATIENT', password_hash: 'unchanged-patient' },
      { user_id: 2, role: 'STAFF', password_hash: 'unchanged-staff' },
      { user_id: 3, role: 'ADMIN', password_hash: 'new-admin' },
    ]);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
