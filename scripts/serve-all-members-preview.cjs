// Local disposable preview only. No production credentials or .env files are loaded.
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const target = {
  host: '127.0.0.1',
  port: 55435,
  database: 'qnext_all_members_preview',
  user: 'qnext_day5',
};
process.env.DATABASE_URL =
  'postgresql://' + target.user + '@' + target.host + ':' + target.port + '/' + target.database;
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.JWT_EXPIRES_IN = '1h';
process.env.NODE_ENV = 'development';
const { Client } = require('pg');
const connect = Client.prototype.connect;
Client.prototype.connect = function (...args) {
  const p = this.connectionParameters;
  if (
    p.host !== target.host ||
    Number(p.port) !== target.port ||
    p.database !== target.database ||
    p.user !== target.user
  )
    throw Error('Blocked a connection outside the isolated preview.');
  return connect.apply(this, args);
};
(async () => {
  const c = new Client(target);
  try {
    await c.connect();
    const r = await c.query('SELECT current_database() AS db,inet_server_port() AS port');
    if (r.rows[0].db !== target.database || r.rows[0].port !== target.port)
      throw Error('Wrong preview database');
  } finally {
    await c.end();
  }
  require(path.join(__dirname, '../src/app')).listen(3003, target.host, () =>
    console.log('QNext all-member preview: http://127.0.0.1:3003/login.html'),
  );
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
