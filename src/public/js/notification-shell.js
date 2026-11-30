/* global QNextAuth */

const patient = QNextAuth.guardPage(['PATIENT']);

const TYPE_DETAILS = {
  'appointment.booked': { title: 'Appointment booked', icon: 'calendar' },
  'appointment.rescheduled': { title: 'Appointment rescheduled', icon: 'calendar' },
  'appointment.cancelled': { title: 'Appointment cancelled', icon: 'calendar' },
  'queue.called': { title: 'Queue update', icon: 'ticket' },
};

const ICONS = {
  calendar:
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/></svg>',
  ticket:
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/></svg>',
};

function initials(name) {
  return (name || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

function formatDateTime(value) {
  return new Date(value).toLocaleString('en-SG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderNotification(notification, { withActions = false } = {}) {
  const details = TYPE_DETAILS[notification.type] || { title: 'Notification', icon: 'calendar' };
  const item = document.createElement('li');
  item.className = `notification-item${notification.isRead ? ' read' : ''}`;
  item.dataset.id = notification.id;
  item.innerHTML = `<span class="notification-icon">${ICONS[details.icon]}</span>
    <div><strong></strong><p></p><time></time></div>
    <span class="unread-dot" aria-label="${notification.isRead ? 'Read' : 'Unread'}"></span>`;
  item.querySelector('strong').textContent = details.title;
  item.querySelector('p').textContent = notification.message;
  item.querySelector('time').textContent = formatDateTime(notification.createdAt);

  if (withActions && !notification.isArchived) {
    const actions = document.createElement('div');
    actions.className = 'notification-actions';
    if (!notification.isRead) {
      actions.innerHTML +=
        '<button type="button" class="secondary" data-action="read">Mark as read</button>';
    }
    actions.innerHTML +=
      '<button type="button" class="secondary" data-action="archive">Archive</button>';
    item.querySelector('div').append(actions);
  }
  return item;
}

async function refreshBadge() {
  const response = await QNextAuth.authFetch('/api/notifications');
  if (!response.ok) throw Error('Unable to refresh unread notifications.');
  const data = await response.json();
  const badge = document.getElementById('bell-badge');
  badge.textContent = data.unreadCount;
  badge.hidden = data.unreadCount === 0;
  return data;
}

if (patient) {
  (
    document.getElementById('user-initials') || document.getElementById('patientHeaderInitials')
  ).textContent = initials(patient.fullName);
  (
    document.getElementById('user-name') || document.getElementById('patientHeaderName')
  ).textContent = patient.fullName;
  document.getElementById('today').textContent = new Date().toLocaleDateString('en-SG', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  (
    document.getElementById('logout-button') || document.getElementById('logoutButton')
  ).addEventListener('click', QNextAuth.logout);
}

window.PatientShell = { patient, initials, renderNotification, refreshBadge };
