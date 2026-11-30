/* global QNextAuth */
'use strict';
(() => {
  let busy = false;
  async function refresh() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const r = await QNextAuth.authFetch('/api/notifications');
      if (!r.ok) return;
      const data = await r.json();
      for (const link of document.querySelectorAll(
        'nav a[href$="notifications.html"], .portal-header-bell, .bell-link',
      )) {
        let badge = link.querySelector('[data-notification-count], #bell-badge');
        if (!badge) {
          badge = document.createElement('span');
          badge.dataset.notificationCount = '';
          link.append(badge);
        }
        badge.dataset.notificationCount = '';
        badge.textContent = data.unreadCount
          ? data.unreadCount > 99
            ? '99+'
            : String(data.unreadCount)
          : '';
        badge.hidden = !data.unreadCount;
        badge.setAttribute('aria-label', data.unreadCount + ' unread notifications');
      }
    } catch {
      /* Retry on focus or the next refresh. */
    } finally {
      busy = false;
    }
  }
  refresh();
  document.addEventListener('qnext:navigation-ready', refresh);
  document.addEventListener('qnext:notifications-updated', refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
  const timer = setInterval(refresh, 30000);
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
})();
