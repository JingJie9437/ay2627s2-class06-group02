const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../../src/public/js/auth-session.js'), 'utf8');

function loadSession(role) {
  const window = { location: {} };
  const localStorage = {
    getItem: jest.fn(() => JSON.stringify({ role })),
    removeItem: jest.fn(),
  };
  vm.runInNewContext(script, { window, localStorage });
  return { auth: window.QNextAuth, window, localStorage };
}

test.each([
  ['PATIENT', './patient-dashboard.html'],
  ['ADMIN', './dashboard.html'],
])('%s keeps its dashboard and cached session', (role, dashboard) => {
  const { auth } = loadSession(role);
  expect(auth.homeForRole(role)).toBe(dashboard);
  expect(auth.guardPage([role])).toEqual({ role });
});

test.each(['STAFF', 'constructor'])('%s is cleared and sent to login', (role) => {
  const { auth, window, localStorage } = loadSession(role);
  expect(auth.homeForRole(role)).toBe('./login.html');
  expect(auth.guardPage(['ADMIN'])).toBeNull();
  expect(window.location.href).toBe('./login.html');
  expect(localStorage.removeItem).toHaveBeenCalledWith('qnextUser');
});
