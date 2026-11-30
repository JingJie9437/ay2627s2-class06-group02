const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { createServer } = require('../server.cjs');
const {
  advanceQueue,
  checkInAppointment,
  createDemoDatabase,
  listTodayAppointments,
} = require('../data/demo-database.cjs');

let server;
let base;
before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test('call next respects room order and permits parallel visits in different rooms', async (t) => {
  const db = await createDemoDatabase();
  t.after(() => db.close());
  for (const id of [2, 1, 3]) await checkInAppointment(db, id);
  assert.equal((await advanceQueue(db, 3, 'call-next')).status, 409);
  assert.equal((await advanceQueue(db, 1, 'complete')).status, 409);
  assert.equal((await advanceQueue(db, 2, 'call-next')).queueStatus, 'CALLED');
  assert.equal((await advanceQueue(db, 1, 'call-next')).queueStatus, 'CALLED');
  assert.equal((await advanceQueue(db, 3, 'call-next')).status, 409);
  await advanceQueue(db, 2, 'complete');
  assert.equal((await advanceQueue(db, 3, 'call-next')).queueStatus, 'CALLED');
  assert.deepEqual(
    (await listTodayAppointments(db)).map((row) => row.queueStatus),
    ['CALLED', 'COMPLETED', 'CALLED'],
  );
  await advanceQueue(db, 2, 'complete');
  assert.equal((await listTodayAppointments(db))[0].queueStatus, 'CALLED');
});

test('concurrent calls in different services cannot double-book the same doctor', async (t) => {
  const db = await createDemoDatabase();
  t.after(() => db.close());
  await db.exec(
    "UPDATE appointments SET room = 'C' WHERE appointment_id = 3; UPDATE queue_tickets SET room = 'C' WHERE appointment_id = 3",
  );
  for (const id of [2, 3]) await checkInAppointment(db, id);
  const results = await Promise.all([2, 3].map((id) => advanceQueue(db, id, 'call-next')));
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
});
after(async () => {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

test('appointments API returns usable sample rows without exposing persistence fields', async () => {
  const response = await fetch(`${base}/api/appointments`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/json/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { appointments } = await response.json();
  assert.equal(appointments.length, 3);
  assert.equal(new Set(appointments.map((row) => row.id)).size, appointments.length);
  for (const row of appointments) {
    for (const field of ['patient', 'doctor', 'service', 'time']) assert.ok(row[field]);
    assert.equal(row.queueStatus, 'PENDING_APPROVAL');
  }
});

test('API rejects writes and the next read still has the original samples', async () => {
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const response = await fetch(`${base}/api/appointments`, { method });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET, HEAD');
  }
  const data = await (await fetch(`${base}/api/appointments`)).json();
  assert.equal(data.appointments.length, 3);
  assert.ok(data.appointments.every((row) => row.queueStatus === 'PENDING_APPROVAL'));
});

test('serves public pages and styles with their proper types', async () => {
  for (const [file, type] of [
    ['/', 'text/html'],
    ['/check-in.html', 'text/html'],
    ['/check-in.js', 'text/javascript'],
    ['/check-in.css', 'text/css'],
    ['/css/workspace.css', 'text/css'],
  ]) {
    const response = await fetch(`${base}${file}`);
    assert.equal(response.status, 200, file);
    assert.ok(response.headers.get('content-type').startsWith(type), file);
  }
});

test('does not expose server code, dependencies, configuration or arbitrary paths', async () => {
  for (const file of [
    '/server.cjs',
    '/data/sample-appointments.cjs',
    '/data/demo-database.cjs',
    '/package.json',
    '/.env',
    '/.git/config',
    '/node_modules/express/package.json',
    '/api/missing',
  ]) {
    assert.equal((await fetch(`${base}${file}`)).status, 404, file);
  }
});

test('database mode reads current bookings and excludes other dates and cancelled visits', async (t) => {
  const db = await createDemoDatabase();
  const dbServer = createServer(() => listTodayAppointments(db));
  t.after(async () => {
    await new Promise((resolve) => dbServer.close(resolve));
    await db.close();
  });
  await new Promise((resolve) => dbServer.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${dbServer.address().port}/api/appointments`;

  const response = await fetch(url);
  assert.equal(response.status, 200);
  const original = await (await fetch(`${base}/api/appointments`)).json();
  assert.deepEqual(await response.json(), original);

  await db.exec(`
    UPDATE appointments SET status = 'CANCELLED' WHERE appointment_id = 1;
    UPDATE appointments SET appointment_date = appointment_date + 1 WHERE appointment_id = 2;
    UPDATE services SET name = 'Updated demo service' WHERE service_id = 2;
  `);
  const updated = await fetch(url);
  assert.equal(updated.status, 200);
  assert.deepEqual(await updated.json(), {
    appointments: [{ ...original.appointments[2], service: 'Updated demo service' }],
  });

  await db.exec('ALTER TABLE appointments RENAME TO unavailable_appointments');
  const unavailable = await fetch(url);
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), {
    error: 'Appointments are temporarily unavailable.',
  });
});

test('reception approves an existing ticket and preserves its identity on retries', async (t) => {
  const db = await createDemoDatabase();
  const dbServer = createServer(
    () => listTodayAppointments(db),
    (id) => checkInAppointment(db, id),
  );
  t.after(async () => {
    await new Promise((resolve) => dbServer.close(resolve));
    await db.close();
  });
  await new Promise((resolve) => dbServer.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${dbServer.address().port}/api/appointments`;
  const post = (id) =>
    fetch(`${url}/${id}/check-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });

  assert.equal((await post('invalid')).status, 400);
  assert.equal((await post(999)).status, 404);
  assert.equal((await fetch(`${url}/1/check-in`, { method: 'POST' })).status, 415);
  const issued = (await db.query('SELECT * FROM queue_tickets ORDER BY ticket_id')).rows;
  assert.equal((await advanceQueue(db, 1, 'call-next')).status, 409);
  const firstAndRepeat = await Promise.all([post(1), post(1)]);
  assert.deepEqual(firstAndRepeat.map((response) => response.status).sort(), [200, 200]);
  for (const response of firstAndRepeat)
    assert.deepEqual(await response.json(), { queue: 'A-001' });

  await db.exec("UPDATE appointments SET status = 'CANCELLED' WHERE appointment_id = 2");
  assert.equal((await post(2)).status, 409);
  await db.exec("UPDATE appointments SET status = 'BOOKED' WHERE appointment_id = 2");
  const second = await post(2);
  assert.equal(second.status, 200);
  assert.deepEqual(await second.json(), { queue: 'B-001' });

  await db.exec(`
    ALTER TABLE appointments ADD CONSTRAINT reject_test_check_in
    CHECK (appointment_id <> 3 OR status <> 'CHECKED_IN');
  `);
  assert.equal((await post(3)).status, 503);
  const afterFailure = await db.query(`
    SELECT a.status, q.ticket_id FROM appointments a
    LEFT JOIN queue_tickets q USING (appointment_id) WHERE a.appointment_id = 3
  `);
  assert.deepEqual(afterFailure.rows, [{ status: 'BOOKED', ticket_id: issued[2].ticket_id }]);
  await db.exec('ALTER TABLE appointments DROP CONSTRAINT reject_test_check_in');

  const otherService = await post(3);
  assert.equal(otherService.status, 200);
  assert.deepEqual(await otherService.json(), { queue: 'B-002' });

  assert.deepEqual((await db.query('SELECT * FROM queue_tickets ORDER BY ticket_id')).rows, issued);
  const { appointments, checkInMode } = await (await fetch(url)).json();
  assert.equal(checkInMode, 'database');
  assert.deepEqual(
    appointments.map((row) => row.queue),
    ['A-001', 'B-001', 'B-002'],
  );
  const { rows } = await db.query(
    `SELECT appointment_id, a.status AS appointment_status, q.status AS queue_status
     FROM appointments a JOIN queue_tickets q USING (appointment_id) ORDER BY appointment_id`,
  );
  assert.deepEqual(
    rows,
    [1, 2, 3].map((appointment_id) => ({
      appointment_id,
      appointment_status: 'CHECKED_IN',
      queue_status: 'WAITING',
    })),
  );
});

test('approval cannot create a missing ticket and pending tickets do not block an approved patient', async (t) => {
  const db = await createDemoDatabase();
  t.after(() => db.close());
  await db.exec('DELETE FROM queue_tickets WHERE appointment_id = 1');
  assert.equal((await checkInAppointment(db, 1)).status, 409);
  assert.equal((await listTodayAppointments(db))[0].queue, undefined);
  assert.equal((await checkInAppointment(db, 3)).queue, 'B-002');
  assert.equal((await advanceQueue(db, 3, 'call-next')).queueStatus, 'CALLED');
});
