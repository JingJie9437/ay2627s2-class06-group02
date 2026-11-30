const path = require('node:path');
const { appPort, host, validateConnection } = require('../scripts/safwan-rehearsal-target.cjs');

if (process.env.QNEXT_SAFWAN_MODE !== 'e2e' || process.env.QNEXT_SAFWAN_GUARD !== '1') {
  throw new Error('Start this configuration through Invoke-QNextSafwanRehearsal.ps1 -Mode E2E.');
}
validateConnection(process.env.DATABASE_URL);

const baseURL = `http://${host}:${appPort}`;
module.exports = {
  testDir: '../e2e-tests',
  testIgnore: '**/something-management.spec.js',
  outputDir: '../test-results/safwan-rehearsal',
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: { browserName: 'chromium', baseURL },
  webServer: {
    command: 'node scripts/safwan-rehearsal.cjs browser-server',
    cwd: path.resolve(__dirname, '..'),
    url: baseURL,
    reuseExistingServer: false,
  },
};
