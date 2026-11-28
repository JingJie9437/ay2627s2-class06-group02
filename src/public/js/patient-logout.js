/* global QNextAuth */

const logoutButton = document.getElementById('logoutButton');

if (logoutButton) {
  logoutButton.addEventListener('click', QNextAuth.logout);
}
