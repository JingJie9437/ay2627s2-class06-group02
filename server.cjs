const http = require('node:http');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const appointments = require('./data/sample-appointments.cjs');

// Serve only the prototype's public assets, never the repository directory.
const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/check-in.html', ['check-in.html', 'text/html; charset=utf-8']],
  ['/check-in.js', ['check-in.js', 'text/javascript; charset=utf-8']],
  ['/check-in.css', ['check-in.css', 'text/css; charset=utf-8']],
  ['/css/workspace.css', ['css/workspace.css', 'text/css; charset=utf-8']],
]);

function createServer() {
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
    if (!['GET', 'HEAD'].includes(request.method)) {
      return json(
        405,
        { error: 'This prototype supports read-only requests.' },
        { Allow: 'GET, HEAD' },
      );
    }
    if (pathname === '/api/appointments') {
      return json(200, { appointments });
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

if (require.main === module) {
  const port = Number(process.env.PORT || 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }
  createServer().listen(port, '127.0.0.1', () => {
    console.log(`QNext sample API prototype: http://localhost:${port}`);
  });
}

module.exports = { createServer };
