/* global QNextAuth */
(() => {
  if (!QNextAuth.guardPage(['PATIENT'])) return;
  const icon = (name) =>
    `<svg aria-hidden="true"><use href="admin-nav-icons.svg#${name}"></use></svg>`;
  const link = (file, name, glyph) => {
    const active = location.pathname.endsWith('/' + file) ? ' aria-current="page"' : '';
    return `<a href="./${file}"${active}>${icon(glyph)}${name}</a>`;
  };
  document.querySelector('.reception-sidebar').innerHTML = `
    <a class="workspace-brand" href="./patient-dashboard.html" aria-label="QNext dashboard">
      <svg class="brand-symbol" viewBox="0 0 48 48" aria-hidden="true">
        <rect x="1" y="1" width="46" height="46" rx="13" fill="#10374a" stroke="#61c8bb" stroke-width="2"/>
        <path fill="#edfff9" d="M18 18v-6a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v4L16 30h-4a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3z"/>
        <path fill="#65dfc5" d="M32 18h4a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-6v6a3 3 0 0 1-3 3h-6a3 3 0 0 1-3-3v-4z"/>
      </svg><span class="brand-wordmark">Q<span>Next</span></span>
    </a>
    <span class="portal-label">Patient portal</span>
    <button type="button" id="menuToggle" aria-controls="patient-nav" aria-expanded="false">Menu</button>
    <nav id="patient-nav" aria-label="Patient navigation">
      <div class="nav-group"><p>Overview</p>${link('patient-dashboard.html', 'Dashboard', 'dashboard')}</div>
      <div class="nav-group"><p>Your visit</p>
        ${link('booking.html', 'Book Appointment', 'calendar')}
        ${link('my-appointments.html', 'My Appointments', 'calendar')}
        ${link('my-queue.html', 'My Queue', 'queue')}
        ${link('queue-check-in.html', 'Queue Ticket &amp; Check-in', 'check')}
${link('notifications.html', 'Notifications', 'clock')}
      </div>
      <div class="nav-group"><p>Account</p>${link('profile.html', 'My Profile', 'doctor')}</div>
    </nav>
    <button type="button" id="logoutButton">${icon('logout')}Log out</button>`;
  document.querySelector('.workspace-topbar').innerHTML = `
    <div class="clinic-identity">${icon('services')}<div><strong>Rivermede Medical Clinic</strong>
      <small>Patient services</small></div></div>
    <a class="desk-role" href="./profile.html" aria-label="My profile">
      <span class="avatar" aria-hidden="true">P</span><span class="account-name">Patient</span></a>`;
  const user = QNextAuth.getStoredUser();
  if (user?.role === 'PATIENT' && user.fullName?.trim()) {
    document.querySelector('.account-name').textContent = user.fullName;
    document.querySelector('.avatar').textContent = user.fullName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase();
  }
  const toggle = document.getElementById('menuToggle');
  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
  });
})();
