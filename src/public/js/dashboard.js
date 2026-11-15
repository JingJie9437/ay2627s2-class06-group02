/* global QNextAuth */

document.getElementById('logoutButton').addEventListener('click', QNextAuth.logout);

async function loadCurrentUser() {
  try {
    const response = await QNextAuth.authFetch('/auth/me');
    if (!response.ok) throw new Error('Unable to load your account. Please sign in again.');
    const user = await response.json();
    document.getElementById('welcome').textContent = `Welcome back, ${user.fullName}`;
    document.getElementById('userEmail').textContent = user.email;
    document.getElementById('userPhone').textContent = user.phone;
    document.getElementById('userRole').textContent = user.role;
    document.getElementById('receptionLink').hidden = user.role !== 'STAFF';
    document.getElementById('patientQueueLink').hidden = user.role !== 'PATIENT';
  } catch (error) {
    console.error(error.message);
  }
}

loadCurrentUser();
