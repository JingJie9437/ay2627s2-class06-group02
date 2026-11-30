/* global QNextAuth */

QNextAuth.guardPage(['PATIENT', 'ADMIN']);

document.getElementById('logoutButton').addEventListener('click', QNextAuth.logout);

async function loadCurrentUser() {
  try {
    const response = await QNextAuth.authFetch('/api/auth/me');
    const user = await response.json();
    if (user.role === 'PATIENT') {
      window.location.replace('/patient-dashboard.html');
      return;
    }
    document.getElementById('welcome').textContent = `Welcome back, ${user.fullName}`;
    document.getElementById('userEmail').textContent = user.email;
    document.getElementById('userPhone').textContent = user.phone;
    document.getElementById('userRole').textContent = user.role;
  } catch (error) {
    console.error(error.message);
  }
}

loadCurrentUser();

const currentUser = QNextAuth.getStoredUser();

if (currentUser?.role === 'ADMIN') {
  document.getElementById('adminFeatures').hidden = false;
}
