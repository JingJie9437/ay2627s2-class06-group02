/* global QNextAuth */
'use strict';
(() => {
  function render() {
    const role = document.body.dataset.portalRole;
    const user = QNextAuth.getStoredUser();
    if (!user || user.role !== role) return;
    const patient = role === 'PATIENT';
    const sidebar = document.querySelector('.patient-sidebar,.reception-sidebar,.sidebar');
    if (!sidebar) return;
    const logout =
      document.getElementById('logoutButton') ||
      document.getElementById('clinicLogout') ||
      document.getElementById('logout') ||
      document.getElementById('logout-button');
    const path = location.pathname.split('/').pop();
    const view = new URLSearchParams(location.search).get('view');
    const active = patient
      ? path === 'queue-check-in.html'
        ? 'my-queue.html'
        : path
      : path === 'admin-dashboard.html'
        ? view === 'appointments'
          ? 'appointments'
          : view === 'check-in'
            ? 'check-in'
            : 'reception'
        : path;
    const groups = patient
      ? [
          [
            'Overview',
            [['Dashboard', 'patient-dashboard.html', 'dashboard', 'patient-dashboard.html']],
          ],
          [
            'Patient Services',
            [
              ['My Profile', 'profile.html', 'doctor', 'profile.html'],
              ['Book Appointment', 'booking.html', 'calendar', 'booking.html'],
              ['My Appointments', 'my-appointments.html', 'calendar', 'my-appointments.html'],
              ['My Queue', 'my-queue.html', 'queue', 'my-queue.html'],
              ['Notifications', 'notifications.html', 'bell', 'notifications.html'],
            ],
          ],
        ]
      : [
          ['Overview', [['Dashboard', 'dashboard.html', 'dashboard', 'dashboard.html']]],
          [
            'Reception',
            [
              ['Reception Dashboard', 'admin-dashboard.html', 'dashboard', 'reception'],
              [
                'Appointments',
                'admin-dashboard.html?view=appointments',
                'calendar',
                'appointments',
              ],
              ['Patient Check-In', 'admin-dashboard.html?view=check-in', 'check', 'check-in'],
              ['Queue Management', 'admin-queue.html', 'queue', 'admin-queue.html'],
            ],
          ],
          [
            'Clinic Management',
            [
              ['Clinic Services', 'admin-services.html', 'services', 'admin-services.html'],
              ['Doctors', 'admin-doctors.html', 'doctor', 'admin-doctors.html'],
              ['Doctor Schedules', 'admin-schedules.html', 'clock', 'admin-schedules.html'],
            ],
          ],
        ];
    document.body.classList.add('portal-modern');
    sidebar.classList.add('portal-sidebar');
    sidebar.setAttribute('aria-label', patient ? 'Patient sidebar' : 'Admin sidebar');
    const brand = document.createElement('a');
    brand.href = patient ? './patient-dashboard.html' : './dashboard.html';
    brand.className = 'portal-brand';
    brand.setAttribute('aria-label', 'QNext home');
    brand.innerHTML =
      '<img src="/icons/qnext-brand.svg" alt="" /><strong>Q<span>Next</span></strong>';
    const toggle = document.createElement('button');
    toggle.id = 'portalMenu';
    toggle.type = 'button';
    toggle.textContent = 'Menu';
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-controls', 'portalNavigation');
    const nav = document.createElement('nav');
    nav.id = 'portalNavigation';
    nav.setAttribute('aria-label', patient ? 'Patient navigation' : 'Admin navigation');
    for (const [title, links] of groups) {
      const group = document.createElement('div');
      group.className = 'portal-nav-group';
      const heading = document.createElement('p');
      heading.textContent = title;
      group.append(heading);
      for (const [label, url, icon, key] of links) {
        const link = document.createElement('a');
        link.href = './' + url;
        link.className = 'portal-nav-link' + (patient ? ' patient-nav-link' : '');
        link.setAttribute('aria-label', label);
        if (key === active) {
          link.setAttribute('aria-current', 'page');
          link.classList.add('active');
        }
        const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        symbol.setAttribute('aria-hidden', 'true');
        const use = document.createElementNS(symbol.namespaceURI, 'use');
        use.setAttribute('href', '/admin-nav-icons.svg#' + icon);
        symbol.append(use);
        const text = document.createElement('span');
        text.textContent = label;
        link.append(symbol, text);
        if (label === 'Notifications') {
          const badge = document.createElement('span');
          badge.dataset.notificationCount = '';
          badge.hidden = true;
          link.append(badge);
        }
        group.append(link);
      }
      nav.append(group);
    }
    const children = [brand];
    if (!patient) {
      const label = document.createElement('span');
      label.className = 'portal-label';
      label.textContent = 'Admin Portal';
      children.push(label);
    }
    children.push(toggle, nav);
    if (logout) {
      logout.className = 'portal-logout';
      logout.removeAttribute('data-shell-logout');
      logout.innerHTML =
        '<svg aria-hidden="true"><use href="/admin-nav-icons.svg#logout"></use></svg><span>Logout</span>';
      children.push(logout);
    }
    sidebar.replaceChildren(...children);
    toggle.addEventListener('click', () => {
      const expanded = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!expanded));
      sidebar.dataset.menuClosed = String(expanded);
    });
    const topbar = document.querySelector('.patient-topbar,.workspace-topbar,.topbar');
    if (topbar) {
      topbar.classList.add('portal-topbar');
      const account = topbar.querySelector('.patient-account,.admin-profile,.desk-role,.user-chip');
      let bell = topbar.querySelector('.bell-link');
      if (patient && !bell) {
        bell = document.createElement('a');
        bell.href = './notifications.html';
        bell.setAttribute('aria-label', 'Notifications');
        bell.innerHTML =
          '<svg aria-hidden="true"><use href="/admin-nav-icons.svg#bell"></use></svg><span data-notification-count hidden></span>';
      }
      if (bell) bell.classList.add('portal-header-bell');
      const clinic = document.createElement('div');
      clinic.className = 'portal-clinic';
      clinic.innerHTML =
        '<img src="/icons/qnext-brand.svg" alt="" /><div><strong>QNext Medical Clinic</strong><small>Appointments &amp; queue management</small></div>';
      const controls = document.createElement('div');
      controls.className = 'portal-topbar-controls';
      if (bell) controls.append(bell);
      if (account) {
        account.classList.add('portal-account');
        const avatar = account.querySelector(
          '#patientHeaderInitials,#clinicInitial,#user-initials,.avatar',
        );
        if (avatar)
          avatar.textContent = (user.fullName || 'My Account')
            .trim()
            .split(/\s+/)
            .filter((word, index, words) => index === 0 || index === words.length - 1)
            .map((word) => word[0])
            .join('')
            .toUpperCase();
        let name = account.querySelector(
          '#patientHeaderName,#clinicUser,#user-name,.account-name,.portal-user-name',
        );
        if (!name) {
          for (const node of account.childNodes)
            if (node.nodeType === Node.TEXT_NODE) node.textContent = '';
          name = document.createElement('span');
          name.className = 'portal-user-name';
          account.append(name);
        }
        name.textContent = user.fullName || (patient ? 'My Account' : 'Admin');
        if (patient && avatar && !account.querySelector('#patientHeaderPhoto')) {
          const photo = document.createElement('img');
          photo.className = 'portal-avatar';
          photo.alt = '';
          photo.hidden = true;
          photo.addEventListener('load', () => {
            photo.hidden = false;
            avatar.hidden = true;
          });
          photo.addEventListener('error', () => {
            photo.hidden = true;
            avatar.hidden = false;
          });
          account.prepend(photo);
          photo.src = '/api/patients/me/photo';
        }
        controls.append(account);
      } else {
        const identity = document.createElement('span');
        identity.className = 'portal-account';
        const avatar = document.createElement('span');
        avatar.className = 'portal-avatar';
        avatar.textContent = (user.fullName || 'A').trim().slice(0, 1).toUpperCase();
        avatar.setAttribute('aria-hidden', 'true');
        const name = document.createElement('span');
        name.className = 'portal-user-name';
        name.textContent = user.fullName || 'Admin';
        identity.append(avatar, name);
        controls.append(identity);
      }
      topbar.replaceChildren(clinic, controls);
    }
    document.dispatchEvent(new Event('qnext:navigation-ready'));
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', render, { once: true });
  else render();
})();
