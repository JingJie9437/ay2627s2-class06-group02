const TOKEN_KEY = 'qnextToken';
const USER_KEY = 'qnextUser';

const ROLE_HOME = {
  PATIENT: './dashboard.html',
  DOCTOR: './dashboard.html',
  STAFF: './dashboard.html',
  ADMIN: './admin-dashboard.html',
};

function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
}

function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

function homeForRole(role) {
  return ROLE_HOME[role] || './dashboard.html';
}

function goToLogin(reason) {
  clearSession();
  window.location.href = reason ? `./login.html?${reason}=1` : './login.html';
}

function logout() {
  goToLogin('loggedOut');
}

async function authFetch(url, options = {}) {
  const token = getToken();
  if (!token) {
    goToLogin();
    throw new Error('Not logged in');
  }
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) {
    goToLogin('expired');
    throw new Error('Session expired');
  }
  return response;
}

window.QNextAuth = {
  saveSession,
  getToken,
  getStoredUser,
  clearSession,
  homeForRole,
  logout,
  authFetch,
};
