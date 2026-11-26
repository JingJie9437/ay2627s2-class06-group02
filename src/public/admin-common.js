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
  byId('logout').addEventListener('click', QNextAuth.logout);
  window.AdminUI = { byId, message, request, authorize, cell, option, ticketLabel, today };
})();
