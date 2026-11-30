/* global QNextAuth, PatientShell */

const list = document.getElementById('notification-list');
const emptyMessage = document.getElementById('notification-empty');
const saveStatus = document.getElementById('save-status');
const switches = {
  appointmentAlerts: document.getElementById('appointmentAlerts'),
  queueAlerts: document.getElementById('queueAlerts'),
};
let view = 'inbox';

async function loadNotifications() {
  const [inboxResponse, archivedResponse] = await Promise.all([
    QNextAuth.authFetch('/api/notifications'),
    QNextAuth.authFetch('/api/notifications?view=archived'),
  ]);
  const inbox = await inboxResponse.json();
  const archived = await archivedResponse.json();
  const shown = view === 'archived' ? archived.notifications : inbox.notifications;

  document.getElementById('metric-unread').textContent = inbox.unreadCount;
  document.getElementById('metric-inbox').textContent = inbox.notifications.length;
  document.getElementById('metric-archived').textContent = archived.notifications.length;
  list.replaceChildren(
    ...shown.map((n) => PatientShell.renderNotification(n, { withActions: true })),
  );
  emptyMessage.hidden = shown.length > 0;
  await PatientShell.refreshBadge();
}

function showAlertCount(prefs) {
  const on = Number(prefs.appointmentAlerts) + Number(prefs.queueAlerts);
  document.getElementById('metric-alerts').textContent = `${on} of 2`;
}

async function loadPreferences() {
  const response = await QNextAuth.authFetch('/api/notifications/preferences');
  const prefs = await response.json();
  switches.appointmentAlerts.checked = prefs.appointmentAlerts;
  switches.queueAlerts.checked = prefs.queueAlerts;
  showAlertCount(prefs);
}

list.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const { id } = button.closest('.notification-item').dataset;
  button.disabled = true;
  try {
    await QNextAuth.authFetch(`/api/notifications/${id}/${button.dataset.action}`, {
      method: 'PATCH',
    });
    await loadNotifications();
  } catch (error) {
    console.error(error.message);
    button.disabled = false;
  }
});

document.querySelectorAll('.inbox-tabs button').forEach((tab) => {
  tab.addEventListener('click', () => {
    view = tab.dataset.view;
    document
      .querySelectorAll('.inbox-tabs button')
      .forEach((other) => other.setAttribute('aria-pressed', String(other === tab)));
    loadNotifications();
  });
});

Object.entries(switches).forEach(([key, input]) => {
  input.addEventListener('change', async () => {
    saveStatus.textContent = 'Saving…';
    try {
      const response = await QNextAuth.authFetch('/api/notifications/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: input.checked }),
      });
      if (!response.ok) throw new Error('Save failed');
      showAlertCount(await response.json());
      saveStatus.textContent = 'Settings saved.';
    } catch {
      input.checked = !input.checked;
      saveStatus.textContent = 'Could not save. Please try again.';
    }
  });
});

if (PatientShell.patient) {
  Promise.all([loadNotifications(), loadPreferences()]).catch((error) =>
    console.error(error.message),
  );
}
