/* global QNextAuth */

QNextAuth.guardPage(['PATIENT']);

async function loadCurrentUser() {
  try {
    const response = await QNextAuth.authFetch('/api/auth/me');
    const user = await response.json();
    document.getElementById('welcome').textContent = `Welcome back, ${user.fullName}`;
    document.getElementById('userEmail').textContent = user.email;
    document.getElementById('userPhone').textContent = user.phone;
    document.getElementById('userRole').textContent = user.role;
  } catch (error) {
    console.error(error.message);
  }
}

loadCurrentUser();
