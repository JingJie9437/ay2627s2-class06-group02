/* global QNextAuth, PatientShell */
'use strict';
// Member 5's dashboard layout, connected to the integrated patient/queue APIs.
(() => {
  if (!PatientShell.patient) return;
  const byId = (id) => document.getElementById(id);
  let loading = false;
  async function json(url) {
    const response = await QNextAuth.authFetch(url);
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Information is unavailable. Please retry.');
    return result;
  }
  async function loadProfile() {
    const status = byId('profileStatus');
    try {
      const me = await json('/api/patients/me');
      byId('welcomeMessage').textContent = 'Welcome, ' + me.fullName;
      byId('metric-role').textContent = me.role;
      byId('account-initials').textContent = PatientShell.initials(me.fullName);
      byId('account-name').textContent = me.fullName;
      byId('account-email').textContent = me.email || 'Not provided';
      byId('account-phone').textContent = me.phone
        ? '+65 ' + me.phone.slice(0, 4) + ' ' + me.phone.slice(4)
        : 'Not provided';
      status.className = 'visually-hidden';
      status.textContent = 'Your patient dashboard is ready.';
    } catch (error) {
      status.className = 'dashboard-load-error';
      status.textContent = error.message;
    }
  }
  async function loadAppointments() {
    const status = byId('appointmentStatus');
    try {
      const appointments = await json('/api/appointments/me');
      if (!Array.isArray(appointments)) throw Error('Invalid appointment data received.');
      const upcoming = appointments
        .filter(
          (a) =>
            ['BOOKED', 'CHECKED_IN'].includes(a.status) &&
            Date.parse(a.appointmentDate + 'T' + a.appointmentTime + '+08:00') > Date.now(),
        )
        .sort((a, b) =>
          (a.appointmentDate + 'T' + a.appointmentTime).localeCompare(
            b.appointmentDate + 'T' + b.appointmentTime,
          ),
        );
      byId('metric-appointments').textContent = String(upcoming.length);
      const next = upcoming[0];
      byId('nextAppointmentLink').href = next ? './my-appointments.html' : './booking.html';
      byId('nextAppointmentLink').textContent = next ? 'View Appointment →' : 'Book Appointment →';
      byId('nextAppointmentTitle').textContent = next
        ? next.serviceName || 'Upcoming appointment'
        : 'No upcoming appointment';
      status.textContent = next
        ? (next.doctorName ? next.doctorName + ' · ' : '') +
          next.appointmentDate +
          ' at ' +
          next.appointmentTime.slice(0, 5)
        : 'You have no upcoming appointments.';
      status.classList.remove('dashboard-load-error');
    } catch (error) {
      byId('metric-appointments').textContent = '—';
      byId('nextAppointmentTitle').textContent = 'Appointment unavailable';
      status.classList.add('dashboard-load-error');
      status.textContent = error.message;
    }
  }
  async function loadQueue() {
    const status = byId('queueStatus');
    try {
      const result = await json('/api/queue/me');
      const ticket = result.ticket;
      byId('metric-queue').textContent =
        ticket && ['WAITING', 'CALLED'].includes(ticket.status) ? '1' : '0';
      const labels = { WAITING: 'Waiting', CALLED: 'Called', COMPLETED: 'Completed' };
      byId('currentQueueTitle').textContent = ticket
        ? window.QNextTicketLabel(ticket.queueNumber, ticket.serviceName) +
          ' — ' +
          (labels[ticket.status] || ticket.status)
        : 'No active queue ticket';
      status.textContent = ticket
        ? ticket.serviceName +
          ' · ' +
          (ticket.status === 'CALLED'
            ? 'Please proceed to the consultation area.'
            : ticket.status === 'COMPLETED'
              ? 'Your visit is complete.'
              : ticket.ticketsAhead + ' ticket(s) ahead.')
        : 'Your queue number appears after reception confirms check-in.';
      status.classList.remove('dashboard-load-error');
    } catch (error) {
      byId('metric-queue').textContent = '—';
      byId('currentQueueTitle').textContent = 'Queue unavailable';
      status.classList.add('dashboard-load-error');
      status.textContent = error.message;
    }
  }
  async function loadNotifications() {
    try {
      const data = await PatientShell.refreshBadge();
      byId('metric-unread').textContent = String(data.unreadCount);
      const recent = data.notifications.slice(0, 3);
      byId('recent-notifications').replaceChildren(
        ...recent.map((n) => PatientShell.renderNotification(n)),
      );
      const empty = byId('recent-empty');
      empty.textContent = 'No notifications yet.';
      empty.hidden = recent.length > 0;
      document.dispatchEvent(new Event('qnext:notifications-updated'));
    } catch (error) {
      byId('metric-unread').textContent = '—';
      byId('recent-notifications').replaceChildren();
      byId('recent-empty').hidden = false;
      byId('recent-empty').textContent = error.message;
    }
  }
  async function loadDashboard() {
    if (loading) return;
    loading = true;
    byId('refreshDashboard').disabled = true;
    try {
      await Promise.allSettled([
        loadProfile(),
        loadAppointments(),
        loadQueue(),
        loadNotifications(),
      ]);
    } finally {
      loading = false;
      byId('refreshDashboard').disabled = false;
    }
  }
  byId('refreshDashboard').addEventListener('click', loadDashboard);
  window.addEventListener('focus', loadDashboard);
  const timer = setInterval(() => {
    if (!document.hidden) loadDashboard();
  }, 30000);
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
  loadDashboard();
})();
