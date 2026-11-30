const fs = require('fs');
const path = require('path');
const pool = require('../../src/models/db');

afterAll(() => pool.end());

async function withLegacyUsers(run) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // A connection-local table isolates this regression from real users and other suites.
    await client.query(`CREATE TEMP TABLE users (
      user_id INTEGER PRIMARY KEY, role VARCHAR(10) NOT NULL, password_hash TEXT,
      CONSTRAINT users_role_check CHECK (role IN ('PATIENT', 'STAFF'))
    ) ON COMMIT DROP`);
    await client.query("INSERT INTO users VALUES (1, 'PATIENT', 'unchanged-patient')");
    const schema = fs.readFileSync(path.join(__dirname, '../../schema.sql'), 'utf8');
    const start = schema.indexOf('-- QNext F12: Upgrade legacy authentication columns');
    const end = schema.indexOf('-- End QNext F12 authentication upgrade.', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    await run(client, schema.slice(start, end));
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

test('legacy authentication upgrade preserves patients and enables only ADMIN and PATIENT', async () => {
  await withLegacyUsers(async (client, upgrade) => {
    await client.query(upgrade);
    await client.query(
      "INSERT INTO users (user_id, role, password_hash) VALUES (3, 'ADMIN', 'new-admin')",
    );
    await client.query(upgrade);
    expect(
      (
        await client.query(
          'SELECT user_id, role, password_hash, preferred_language, failed_login_count FROM users ORDER BY user_id',
        )
      ).rows,
    ).toEqual([
      {
        user_id: 1,
        role: 'PATIENT',
        password_hash: 'unchanged-patient',
        preferred_language: 'en',
        failed_login_count: 0,
      },
      {
        user_id: 3,
        role: 'ADMIN',
        password_hash: 'new-admin',
        preferred_language: 'en',
        failed_login_count: 0,
      },
    ]);
    await expect(
      client.query("INSERT INTO users (user_id, role) VALUES (4, 'STAFF')"),
    ).rejects.toMatchObject({ code: '23514', constraint: 'users_role_check' });
  });
});

test('legacy authentication upgrade stops before changing a table with a STAFF account', async () => {
  await withLegacyUsers(async (client, upgrade) => {
    await client.query("INSERT INTO users VALUES (2, 'STAFF', 'unchanged-staff')");
    await client.query('SAVEPOINT before_upgrade');
    await expect(client.query(upgrade)).rejects.toMatchObject({
      code: '23514',
      message: 'Authentication upgrade stopped: users with unsupported roles exist.',
    });
    await client.query('ROLLBACK TO SAVEPOINT before_upgrade');
    expect((await client.query('SELECT * FROM users ORDER BY user_id')).rows).toEqual([
      { user_id: 1, role: 'PATIENT', password_hash: 'unchanged-patient' },
      { user_id: 2, role: 'STAFF', password_hash: 'unchanged-staff' },
    ]);
  });
});
