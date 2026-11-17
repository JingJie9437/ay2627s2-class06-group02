const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { createServer } = require('../server.cjs');

let server;
let base;
before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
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
    assert.equal(row.queue, undefined);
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
  assert.ok(data.appointments.every((row) => !row.queue));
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
    '/package.json',
    '/.env',
    '/.git/config',
    '/node_modules/express/package.json',
    '/api/missing',
  ]) {
    assert.equal((await fetch(`${base}${file}`)).status, 404, file);
  }
});
