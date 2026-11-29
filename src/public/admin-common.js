/* global QNextAuth */
(() => {
  const byId = (id) => document.getElementById(id);
  function message(text, error = false) {
    byId('message').textContent = text;
    byId('message').classList.toggle(
      'quiet',
      !error && ['Appointments are up to date.', 'Queue is up to date.'].includes(text),
    );
    byId('message').dataset.error = String(error);
  }
  async function request(url, options = {}) {
    const response = await QNextAuth.authFetch(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers },
    });
    if (response.status === 403) {
      byId('protectedContent').hidden = true;
      byId('details')?.close();
      byId('welcome').textContent = 'Admin access is required.';
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Unable to complete this request.');
    return data;
  }
  async function authorize() {
    try {
      const user = await request('/api/auth/me');
      if (user.role !== 'ADMIN' || user.status !== 'ACTIVE')
        throw new Error('Admin access is required.');
      byId('welcome').textContent = `Welcome, ${user.fullName}`;
      byId('protectedContent').hidden = false;
      return true;
    } catch (error) {
      byId('welcome').textContent = 'Admin sign-in could not be verified.';
      const details =
        error instanceof TypeError
          ? location.protocol === 'file:'
            ? 'Open QNext through the running app server and sign in.'
            : 'Could not reach QNext. Reload the page to try again.'
          : error.message;
      message(details, true);
      return false;
    }
  }
  function cell(row, text) {
    const td = document.createElement('td');
    td.textContent = text;
    row.append(td);
    return td;
  }
  function option(select, value, text) {
    const element = document.createElement('option');
    element.value = value;
    element.textContent = text;
    select.append(element);
  }
  const today = () =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Singapore',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  const views = ['appointments', 'check-in'];
  const requested = new URLSearchParams(location.search).get('view');
  const view = location.pathname.endsWith('/admin-queue.html')
    ? 'queue'
    : views.includes(requested)
      ? requested
      : 'dashboard';

  document.body.dataset.view = view;
  byId('sidebar').innerHTML =
    `<a class="workspace-brand" href="admin-dashboard.html" aria-label="QNext dashboard">
        <svg class="brand-symbol" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="0 0 48 48">
          <rect x="1" y="1" width="46" height="46" rx="13" fill="#10374a" stroke="#61c8bb" stroke-width="2"/>
          <path fill="#edfff9" d="M18 18v-6a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v4L16 30h-4a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3z"/>
          <path fill="#65dfc5" d="M32 18h4a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-6v6a3 3 0 0 1-3 3h-6a3 3 0 0 1-3-3v-4z"/>
        </svg>
        <span class="brand-wordmark">Q<span>Next</span></span>
      </a>
    <span class="portal-label">Admin portal</span>
    <button type="button" id="menuToggle" aria-expanded="false" aria-controls="admin-nav">Menu</button>
    <nav id="admin-nav" aria-label="Admin navigation"></nav>
    <button type="button" id="logout"><svg aria-hidden="true"><use href="admin-nav-icons.svg#logout"/></svg>Log out</button>`;
  byId('topbar').innerHTML =
    `<div class="clinic-identity"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M5 21V6l7-3 7 3v15M10 21v-4h4v4m-2-13v5m-2.5-2.5h5"/></svg><div><strong>QNext Medical Clinic</strong><small>Appointments &amp; queue management</small></div></div>
    <span class="desk-role"><span class="avatar" aria-hidden="true">R</span>Reception</span>`;
  byId('menuToggle').addEventListener('click', () => {
    const expanded = byId('menuToggle').getAttribute('aria-expanded') === 'true';
    byId('menuToggle').setAttribute('aria-expanded', String(!expanded));
  });
  function displayDate(date) {
    byId('displayDate').textContent = new Intl.DateTimeFormat('en-SG', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(date + 'T12:00:00Z'));
    byId('displayDate').dateTime = date;
  }
  displayDate(today());

  const navigation = [
    { title: 'Overview', links: [['dashboard', 'Dashboard', 'admin-dashboard.html', 'dashboard']] },
    {
      title: 'Clinic Management',
      links: [
        ['services', 'Clinic Services', 'admin-services.html', 'services'],
        ['doctors', 'Doctors', 'admin-doctors.html', 'doctor'],
        ['schedules', 'Doctor Schedules', 'admin-schedules.html', 'clock'],
      ],
    },
    {
      title: 'Operations',
      links: [
        ['appointments', 'Appointments', 'admin-dashboard.html?view=appointments', 'calendar'],
        ['check-in', 'Patient Check-In', 'admin-dashboard.html?view=check-in', 'check'],
        ['queue', 'Queue Management', 'admin-queue.html', 'queue'],
      ],
    },
  ];
  for (const { title, links } of navigation) {
    const group = document.createElement('div');
    group.className = 'nav-group';
    if (title) {
      const heading = document.createElement('p');
      heading.textContent = title;
      group.append(heading);
    }
    for (const [key, label, url, icon] of links) {
      const link = document.createElement('a');
      link.href = url;
      const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      symbol.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS(symbol.namespaceURI, 'use');
      use.setAttribute('href', 'admin-nav-icons.svg#' + icon);
      symbol.append(use);
      link.append(symbol, label);
      if (key === view) link.setAttribute('aria-current', 'page');
      group.append(link);
    }
    byId('admin-nav').append(group);
  }
  byId('logout').addEventListener('click', QNextAuth.logout);
  window.AdminUI = {
    view,
    byId,
    message,
    request,
    authorize,
    cell,
    option,
    ticketLabel: window.QNextTicketLabel,
    today,
    displayDate,
  };
})();
