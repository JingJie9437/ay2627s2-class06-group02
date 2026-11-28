const USER_KEY = 'qnextUser';

const ROLE_HOME = {
  PATIENT: './patient-dashboard.html',
  ADMIN: './dashboard.html',
};

function saveSession(user) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
}

function clearSession() {
  localStorage.removeItem(USER_KEY);
}

function homeForRole(role) {
  return ROLE_HOME[role] || './dashboard.html';
}

function goToLogin(reason) {
  clearSession();
  window.location.href = reason ? `./login.html?${reason}=1` : './login.html';
}

async function logout() {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } finally {
    goToLogin('loggedOut');
  }
}

function guardPage(allowedRoles) {
  const user = getStoredUser();
  if (!user) {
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
  const response = await fetch(url, { ...options, credentials: 'same-origin' });
  if (response.status === 401) {
    goToLogin('expired');
    throw new Error('Session expired');
  }
  return response;
}

window.QNextAuth = {
  saveSession,
  getStoredUser,
  clearSession,
  homeForRole,
  logout,
  guardPage,
  authFetch,
};
