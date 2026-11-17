const TOKEN_KEY = 'qnextToken';
const USER_KEY = 'qnextUser';

const ROLE_HOME = {
  PATIENT: './dashboard.html',
  ADMIN: './dashboard.html',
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

function guardPage(allowedRoles) {
  const user = getStoredUser();
  if (!getToken() || !user) {
    goToLogin();
    return null;
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    window.location.href = homeForRole(user.role);
    return null;
  }
  return user;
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
  guardPage,
  authFetch,
};
