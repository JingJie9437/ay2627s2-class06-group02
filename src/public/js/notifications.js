/* global QNextAuth, PatientShell */

const list = document.getElementById('notification-list');
const emptyMessage = document.getElementById('notification-empty');
const saveStatus = document.getElementById('save-status');
const switches = {
  appointmentAlerts: document.getElementById('appointmentAlerts'),
  queueAlerts: document.getElementById('queueAlerts'),
};
Object.values(switches).forEach((input) => {
  input.disabled = true;
});
let view = 'inbox';
let loadVersion = 0;
async function request(url, options) {
  const r = await QNextAuth.authFetch(url, options);
  const data = await r.json();
  if (!r.ok) throw Error(data.error || 'Notifications are unavailable. Please retry.');
  return data;
}
const loadStatus = document.createElement('p');
loadStatus.setAttribute('role', 'status');
list.before(loadStatus);
const retry = document.createElement('button');
retry.type = 'button';
retry.textContent = 'Retry notifications';
retry.hidden = true;
loadStatus.after(retry);
retry.addEventListener('click', () => {
  loadNotifications();
  loadPreferences().catch((error) => {
    saveStatus.textContent = error.message;
    retry.hidden = false;
  });
});

async function loadNotifications() {
  const version = ++loadVersion;
  retry.hidden = true;
  loadStatus.textContent = 'Loading notifications...';
  try {
    const [inbox, archived] = await Promise.all([
      request('/api/notifications'),
      request('/api/notifications?view=archived'),
    ]);
    if (version !== loadVersion) return;
    const shown = view === 'archived' ? archived.notifications : inbox.notifications;
    document.getElementById('metric-unread').textContent = inbox.unreadCount;
    document.getElementById('metric-inbox').textContent = inbox.notifications.length;
    document.getElementById('metric-archived').textContent = archived.notifications.length;
    list.replaceChildren(
      ...shown.map((n) => PatientShell.renderNotification(n, { withActions: true })),
    );
    emptyMessage.hidden = shown.length > 0;
    loadStatus.textContent = '';
    await PatientShell.refreshBadge();
    document.dispatchEvent(new Event('qnext:notifications-updated'));
  } catch (error) {
    if (version === loadVersion) {
      loadStatus.textContent = error.message;
      retry.hidden = false;
    }
  }
}

function showAlertCount(prefs) {
  const on = Number(prefs.appointmentAlerts) + Number(prefs.queueAlerts);
  document.getElementById('metric-alerts').textContent = `${on} of 2`;
}

async function loadPreferences() {
  const response = await QNextAuth.authFetch('/api/notifications/preferences');
  if (!response.ok) throw Error('Notification preferences could not be loaded.');
  const prefs = await response.json();
  switches.appointmentAlerts.checked = prefs.appointmentAlerts;
  switches.queueAlerts.checked = prefs.queueAlerts;
  showAlertCount(prefs);
  Object.values(switches).forEach((input) => {
    input.disabled = false;
  });
  saveStatus.textContent = '';
}

list.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const { id } = button.closest('.notification-item').dataset;
  button.disabled = true;
  try {
    await request(`/api/notifications/${id}/${button.dataset.action}`, {
      method: 'PATCH',
    });
    await loadNotifications();
  } catch (error) {
    loadStatus.textContent = error.message;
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
    Object.values(switches).forEach((control) => {
      control.disabled = true;
    });
    try {
      const response = await QNextAuth.authFetch('/api/notifications/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: input.checked }),
      });
      if (!response.ok) throw new Error('Save failed');
      const prefs = await response.json();
      switches.appointmentAlerts.checked = prefs.appointmentAlerts;
      switches.queueAlerts.checked = prefs.queueAlerts;
      showAlertCount(prefs);
      saveStatus.textContent = 'Settings saved.';
    } catch {
      input.checked = !input.checked;
      saveStatus.textContent = 'Could not save. Please try again.';
    } finally {
      Object.values(switches).forEach((control) => {
        control.disabled = false;
      });
    }
  });
});

if (PatientShell.patient) {
  Promise.all([loadNotifications(), loadPreferences()]).catch((error) => {
    saveStatus.textContent = error.message;
    retry.hidden = false;
  });
}

window.addEventListener('focus', () => {
  if (PatientShell.patient) loadNotifications();
});
const refreshTimer = setInterval(() => {
  if (!document.hidden && PatientShell.patient) loadNotifications();
}, 30000);
window.addEventListener('pagehide', () => clearInterval(refreshTimer), { once: true });
