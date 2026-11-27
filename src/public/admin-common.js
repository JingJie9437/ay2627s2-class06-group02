/* global QNextAuth */
(() => {
  const byId = (id) => document.getElementById(id);
  function message(text, error = false) {
    byId('message').textContent = text;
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
            : 'Could not reach QNext. Select Refresh to try again.'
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
  const ticketLabel = (number) => (number ? `Q-${String(number).padStart(3, '0')}` : 'Not issued');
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

  const navigation = [
    { links: [['dashboard', 'Dashboard', 'admin-dashboard.html', 'dashboard']] },
    {
      title: 'Reception',
      links: [
        ['appointments', 'Appointments', 'admin-dashboard.html?view=appointments', 'calendar'],
        ['check-in', 'Patient Check-In', 'admin-dashboard.html?view=check-in', 'check'],
        ['queue', 'Queue Management', 'admin-queue.html', 'queue'],
      ],
    },
    {
      title: 'Clinic Management',
      links: [
        ['services', 'Clinic Services', 'admin-services.html', 'services'],
        ['doctors', 'Doctor Management', 'admin-doctors.html', 'doctor'],
        ['schedules', 'Doctor Schedules', 'admin-schedules.html', 'clock'],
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
  window.AdminUI = { view, byId, message, request, authorize, cell, option, ticketLabel, today };
})();
