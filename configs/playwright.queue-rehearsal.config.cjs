const path = require('node:path');
const { appPort, host, validateConnection } = require('../scripts/queue-rehearsal-target.cjs');

if (process.env.QNEXT_QUEUE_MODE !== 'e2e' || process.env.QNEXT_QUEUE_GUARD !== '1') {
  throw new Error('Start this configuration through Invoke-QNextQueueRehearsal.ps1 -Mode E2E.');
}
validateConnection(process.env.DATABASE_URL);

const baseURL = `http://${host}:${appPort}`;
module.exports = {
  testDir: '../e2e-tests',
  testIgnore: '**/something-management.spec.js',
  outputDir: '../test-results/queue-rehearsal',
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: { browserName: 'chromium', baseURL },
  webServer: {
    command: 'node scripts/queue-rehearsal.cjs browser-server',
    cwd: path.resolve(__dirname, '..'),
    url: baseURL,
    reuseExistingServer: false,
  },
};
