// Local disposable preview only. No production credentials or .env files are loaded.
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const appPort = Number(process.env.QNEXT_PREVIEW_PORT || 3000);
if (!Number.isInteger(appPort) || appPort < 1024 || appPort > 65535)
  throw Error('QNEXT_PREVIEW_PORT must be a port between 1024 and 65535.');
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
  const c = new Client({ ...target, connectionTimeoutMillis: 5000 });
  try {
    await c.connect();
    const r = await c.query('SELECT current_database() AS db,inet_server_port() AS port');
    if (r.rows[0].db !== target.database || r.rows[0].port !== target.port)
      throw Error('Wrong preview database');
  } finally {
    await c.end();
  }
  const app = require(path.join(__dirname, '../src/app'));
  const pool = require(path.join(__dirname, '../src/models/db'));
  const server = app.listen(appPort, target.host, () => {
    console.log('QNext all-member preview: http://localhost:' + appPort + '/login.html');
    console.log('Keep this terminal open. Press Ctrl+C to stop.');
  });
  server.on('error', (error) => {
    console.error(
      error.code === 'EADDRINUSE'
        ? 'Port ' +
            appPort +
            ' is already in use. Stop the previous QNext terminal with Ctrl+C, then run npm run start:preview again.'
        : error.message,
    );
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => server.close(() => pool.end().finally(() => process.exit(0))));
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
