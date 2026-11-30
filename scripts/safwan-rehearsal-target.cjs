const database = 'qnext_safwan_rehearsal_d79205d';
const host = '127.0.0.1';
const dbPort = 5433;
const appPort = 3003;

function validateConnection(value) {
  try {
    const url = new URL(value);
    if (
      url.protocol === 'postgresql:' &&
      url.hostname === host &&
      url.port === String(dbPort) &&
      url.pathname === `/${database}` &&
      !url.href.includes('?') &&
      !url.href.includes('#') &&
      url.username &&
      url.password
    ) {
      decodeURIComponent(url.username);
      decodeURIComponent(url.password);
      return `postgresql://${url.username}:${url.password}@${host}:${dbPort}/${database}`;
    }
  } catch {
    // URL parser errors can include the supplied connection string.
  }
  throw new Error('Expected a process-only connection to the exact Safwan rehearsal database.');
}

function installPgGuard() {
  const url = new URL(validateConnection(process.env.DATABASE_URL));
  const { Client } = require('pg');
  const installed = Symbol.for('qnext.safwanRehearsal.pgGuard');
  if (Client.prototype[installed]) return;
  const connect = Client.prototype.connect;
  Client.prototype.connect = function connectToRehearsal(...args) {
    const target = this.connectionParameters;
    if (
      target.database !== database ||
      target.host !== host ||
      Number(target.port) !== dbPort ||
      target.user !== decodeURIComponent(url.username)
    ) {
      throw new Error('Blocked a PostgreSQL connection outside the Safwan rehearsal target.');
    }
    return connect.apply(this, args);
  };
  Object.defineProperty(Client.prototype, installed, { value: true });
}

// Preloaded into Node children and again inside Jest's isolated module registry.
if (process.env.QNEXT_SAFWAN_GUARD === '1') installPgGuard();

module.exports = { database, host, dbPort, appPort, validateConnection, installPgGuard };
