/* global QNextAuth */

(() => {
  const clinicTimeZone = 'Asia/Singapore';
  const isoClinicDate = new Intl.DateTimeFormat('sv-SE', { timeZone: clinicTimeZone });

  function clinicToday() {
    return isoClinicDate.format(new Date());
  }

  const dateLabel = document.getElementById('clinicDate');
  dateLabel.dateTime = clinicToday();
  dateLabel.textContent = new Intl.DateTimeFormat('en-SG', {
    dateStyle: 'full',
    timeZone: clinicTimeZone,
  }).format(new Date());

  const clinicUser = QNextAuth.getStoredUser();
  if (clinicUser?.fullName) {
    document.getElementById('clinicUser').textContent = clinicUser.fullName;
    document.getElementById('clinicInitial').textContent = clinicUser.fullName[0].toUpperCase();
  }
  document.getElementById('clinicLogout').addEventListener('click', QNextAuth.logout);

  document.querySelectorAll('[data-open]').forEach((button) => {
    button.addEventListener('click', () =>
      document.getElementById(button.dataset.open).showModal(),
    );
  });
  document.querySelectorAll('[data-close]').forEach((button) => {
    button.addEventListener('click', () => button.closest('dialog').close());
  });

  function setClinicStats(values) {
    values.forEach((value, index) => {
      document.getElementById('stat' + index).textContent = value;
    });
  }

  function recordIdentity(cell, label, initials, photo) {
    const identity = document.createElement('span');
    identity.className = 'record-identity';
    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = initials;
    const name = document.createElement('strong');
    name.textContent = label;
    identity.append(photo || avatar, name);
    cell.append(identity);
  }

  function doctorInitials(name) {
    return name
      .trim()
      .replace(/^dr\.?\s+/i, '')
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase();
  }

  function clinicStatus(cell, label, active) {
    const status = document.createElement('span');
    status.className = active ? 'status' : 'status inactive';
    status.textContent = label;
    cell.append(status);
  }

  function clinicRowMessage(table, columns, message) {
    table.replaceChildren();
    const cell = table.insertRow().insertCell();
    cell.colSpan = columns;
    cell.textContent = message;
  }

  async function clinicApi(url, options) {
    const response = await fetch(url, options);
    if (response.status === 401 || response.status === 403) {
      throw new Error('Please log in as Admin to manage clinic records.');
    }
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new Error(result?.error || 'Unable to complete this request.');
    if (result === null) throw new Error('The server returned an unexpected response.');
    return result;
  }

  function clinicJson(method, body) {
    return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  }

  function clinicAction(cell, label, handler, { danger = false, disabled = false } = {}) {
    cell.className = 'actions';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.disabled = disabled;
    if (danger) button.dataset.danger = '';
    button.addEventListener('click', () => handler(button));
    cell.append(button);
  }

  function clinicPager(size, recordName, render) {
    const counter = document.getElementById('recordCount');
    const pagination = document.getElementById('tablePagination');
    let page = 1;
    let current = [];
    let total = 0;

    function paint() {
      const last = Math.max(1, Math.ceil(current.length / size));
      page = Math.min(page, last);
      const start = (page - 1) * size;
      const visible = current.slice(start, start + size);
      render(visible);
      pagination.replaceChildren();
      counter.textContent = total
        ? 'Showing ' +
          (visible.length ? start + 1 + '–' + (start + visible.length) : '0') +
          ' of ' +
          total +
          ' ' +
          recordName
        : '';
      if (!total) return;

      function addButton(label, target, accessibleLabel, selected = false) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.setAttribute('aria-label', accessibleLabel);
        button.disabled = target < 1 || target > last;
        if (selected) button.setAttribute('aria-current', 'page');
        button.addEventListener('click', () => {
          page = target;
          paint();
          pagination.querySelector('[aria-current="page"]')?.focus();
        });
        pagination.append(button);
      }
      addButton('‹', page - 1, 'Previous page');
      const firstShown = Math.max(1, Math.min(page - 2, last - 4));
      for (let number = firstShown; number <= Math.min(last, firstShown + 4); number++) {
        addButton(number, number, 'Page ' + number, number === page);
      }
      addButton('›', page + 1, 'Next page');
    }

    return (records, totalRecords, reset = false) => {
      if (reset) page = 1;
      current = records;
      total = totalRecords;
      paint();
    };
  }

  window.QNextClinic = {
    clinicAction,
    clinicApi,
    clinicJson,
    clinicPager,
    clinicRowMessage,
    clinicStatus,
    clinicToday,
    doctorInitials,
    recordIdentity,
    setClinicStats,
  };
})();
