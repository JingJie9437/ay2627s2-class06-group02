const http = require('node:http');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const sampleAppointments = require('./data/sample-appointments.cjs');

// Serve only the prototype's public assets, never the repository directory.
const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/check-in.html', ['check-in.html', 'text/html; charset=utf-8']],
  ['/check-in.js', ['check-in.js', 'text/javascript; charset=utf-8']],
  ['/check-in.css', ['check-in.css', 'text/css; charset=utf-8']],
  ['/css/workspace.css', ['css/workspace.css', 'text/css; charset=utf-8']],
]);

function createServer(listAppointments = () => sampleAppointments, saveCheckIn, advanceQueue) {
  return http.createServer(async (request, response) => {
    const send = (status, type, body, headers = {}) => {
      response.writeHead(status, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...headers,
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    };
    const json = (status, data, headers) =>
      send(status, 'application/json; charset=utf-8', JSON.stringify(data), headers);

    let pathname;
    try {
      pathname = new URL(request.url, 'http://localhost').pathname;
    } catch {
      return json(400, { error: 'Invalid request URL.' });
    }
    const visit = pathname.match(/^\/api\/appointments\/([^/]+)\/(check-in|call-next|complete)$/);
    const updateVisit = visit?.[2] === 'check-in' ? saveCheckIn : advanceQueue;
    if (visit && updateVisit && request.method === 'POST') {
      const contentType = request.headers['content-type']?.split(';')[0].trim().toLowerCase();
      if (contentType !== 'application/json') {
        return json(415, { error: 'Appointment updates must use application/json.' });
      }
      const id = Number(visit[1]);
      if (!/^\d+$/.test(visit[1]) || !Number.isInteger(id) || id < 1 || id > 2147483647) {
        return json(400, { error: 'Invalid appointment ID.' });
      }
      try {
        const { status, ...result } = await updateVisit(id, visit[2]);
        return json(status, result);
      } catch {
        return json(503, { error: 'Unable to update the appointment. Please try again.' });
      }
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      return json(
        405,
        { error: 'This route supports read-only requests.' },
        { Allow: 'GET, HEAD' },
      );
    }
    if (pathname === '/api/appointments') {
      try {
        const appointments = await listAppointments();
        return json(
          200,
          saveCheckIn ? { appointments, checkInMode: 'database' } : { appointments },
        );
      } catch {
        return json(503, { error: 'Appointments are temporarily unavailable.' });
      }
    }
    if (pathname === '/favicon.ico') {
      response.writeHead(204);
      return response.end();
    }
    const asset = publicFiles.get(pathname);
    if (!asset) return json(404, { error: 'Not found.' });
    try {
      const body = await readFile(path.join(__dirname, asset[0]));
      send(200, asset[1], body);
    } catch {
      json(500, { error: 'Unable to load this page. Please try again.' });
    }
  });
}

async function start() {
  const port = Number(process.env.PORT || 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }
  let listAppointments;
  let saveCheckIn;
  let updateQueue;
  if (process.argv.includes('--database')) {
    const {
      createDemoDatabase,
      listTodayAppointments,
      checkInAppointment,
      advanceQueue,
    } = require('./data/demo-database.cjs');
    const db = await createDemoDatabase();
    listAppointments = () => listTodayAppointments(db);
    saveCheckIn = (id) => checkInAppointment(db, id);
    updateQueue = (id, action) => advanceQueue(db, id, action);
  }
  const mode = listAppointments ? 'local database' : 'sample data';
  createServer(listAppointments, saveCheckIn, updateQueue).listen(port, '127.0.0.1', () => {
    console.log(`QNext demo (${mode}): http://localhost:${port}`);
  });
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Unable to start QNext:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { createServer };
