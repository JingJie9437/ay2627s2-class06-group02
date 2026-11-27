const url = new URL(process.env.DATABASE_URL || '');
const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ''));

if (
  !['localhost', '127.0.0.1', '::1'].includes(url.hostname) ||
  databaseName !== 'qnext_ticket_demo'
) {
  throw new Error('Queue demo reset is restricted to the local qnext_ticket_demo database.');
}

require('./reset');
