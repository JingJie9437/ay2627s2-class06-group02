/* global QNextAuth, PatientShell */

async function loadDashboard() {
  if (!PatientShell.patient) return;
  try {
    const [meResponse, notificationData] = await Promise.all([
      QNextAuth.authFetch('/api/auth/me'),
      PatientShell.refreshBadge(),
    ]);
    const me = await meResponse.json();

    document.getElementById('page-subtitle').textContent =
      `Welcome back, ${me.fullName}! Manage your appointments, queue and account here.`;
    document.getElementById('metric-role').textContent = me.role;
    document.getElementById('metric-unread').textContent = notificationData.unreadCount;
    document.getElementById('account-initials').textContent = PatientShell.initials(me.fullName);
    document.getElementById('account-name').textContent = me.fullName;
    document.getElementById('account-email').textContent = me.email;
    document.getElementById('account-phone').textContent =
      `+65 ${me.phone.slice(0, 4)} ${me.phone.slice(4)}`;

    const recent = notificationData.notifications.slice(0, 3);
    const list = document.getElementById('recent-notifications');
    list.replaceChildren(...recent.map((n) => PatientShell.renderNotification(n)));
    document.getElementById('recent-empty').hidden = recent.length > 0;
  } catch (error) {
    console.error(error.message);
  }
}

loadDashboard();
