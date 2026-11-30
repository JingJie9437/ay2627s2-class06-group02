/* global AdminUI */
(() => {
  const { view, byId, message, request, authorize, cell, option, ticketLabel, today } = AdminUI;
  const summaryCounts = {
    totalCount: 'appointments',
    checkedInCount: 'checked_in',
    waitingCount: 'waiting',
    completedCount: 'completed',
  };
  let busy = false;
  let authorized = false;
  let rows = [];
  let optionDate;
  let dayAppointments = [];
  byId('date').value = today();
  const checkInView = view === 'check-in';
  if (view !== 'dashboard') {
    const title = checkInView ? 'Patient Check-In' : 'Appointments';
    document.querySelector('h1').textContent = title;
    document.title = title + ' | QNext';
    document.querySelector('.kpis').hidden = !checkInView;
    byId('roster-title').textContent = checkInView ? 'Today’s appointments' : 'Appointment search';
    byId('date').readOnly = checkInView;
    byId('subtitle').textContent = checkInView
      ? 'Confirm arrivals and approve reserved queue tickets for today’s visits.'
      : 'Find bookings by patient, reference, date, doctor or service.';
    byId('queuePreview').hidden = true;
    byId('openAppointments').hidden = true;
  }
  function setBusy(value) {
    busy = value;
    for (const control of byId('filters').querySelectorAll('input, select, button'))
      control.disabled = value;
    for (const button of byId('appointments').querySelectorAll('button')) button.disabled = value;
  }
  function details(appointment) {
    const fields = byId('detailFields');
    fields.replaceChildren();
    for (const [name, value] of Object.entries({
      Reference: appointment.booking_reference,
      Patient: appointment.full_name,
      Doctor: appointment.doctor_name,
      Service: appointment.service_name,
      Date: appointment.appointment_date,
      Time: appointment.appointment_time,
      Status: appointment.status,
      Ticket: ticketLabel(appointment.queue_number, appointment.service_name),
    })) {
      const term = document.createElement('dt');
      term.textContent = name;
      const description = document.createElement('dd');
      description.textContent = value;
      fields.append(term, description);
    }
    byId('details').showModal();
  }
  function element(tag, text, className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function patientName(appointment, showDetails = false, subtitle = appointment.booking_reference) {
    const identity = element('div', '', 'patient-identity');
    const initials = appointment.full_name
      .trim()
      .split(/\s+/)
      .map((part) => part[0]);
    const avatar = element(
      'span',
      initials.length > 1 ? initials[0] + initials.at(-1) : initials[0],
      'patient-initials',
    );
    avatar.setAttribute('aria-hidden', 'true');
    const copy = document.createElement('div');
    const name = element(showDetails ? 'button' : 'strong', appointment.full_name, 'patient-name');
    if (showDetails) {
      name.type = 'button';
      name.setAttribute(
        'aria-label',
        `View ${appointment.full_name}, ${appointment.booking_reference}`,
      );
      name.addEventListener('click', () => details(appointment));
    }
    copy.append(name, element('small', subtitle));
    identity.append(avatar, copy);
    return identity;
  }

  const labels = {
    BOOKED: 'Booked',
    CHECKED_IN: 'Checked in',
    WAITING: 'Waiting',
    CALLED: 'In progress',
    IN_CONSULTATION: 'In progress',
    COMPLETED: 'Completed',
    CANCELLED: 'Cancelled',
  };

  function renderQueue(appointments) {
    const container = byId('queueGroups');
    container.replaceChildren();
    const services = new Map();
    for (const row of appointments) {
      if (
        row.status !== 'CHECKED_IN' ||
        !['WAITING', 'CALLED', 'IN_CONSULTATION'].includes(row.queue_status)
      )
        continue;
      if (!services.has(row.service_id)) services.set(row.service_id, []);
      services.get(row.service_id).push(row);
    }
    for (const group of services.values()) {
      const section = element('section', '', 'queue-group');
      const waiting = group
        .filter((row) => row.queue_status === 'WAITING')
        .sort((a, b) => a.queue_number - b.queue_number);
      const heading = element('div', '', 'queue-group-title');
      heading.append(
        element('h3', group[0].service_name),
        element('span', waiting.length + ' waiting', 'badge'),
      );
      section.append(heading);
      const called = group.find((row) => ['CALLED', 'IN_CONSULTATION'].includes(row.queue_status));
      for (const [label, row] of [
        ['Now serving', called],
        ['Next in queue', waiting[0]],
      ]) {
        section.append(element('h4', label));
        if (row) {
          const line = element('div', '', 'queue-line');
          const time = row.appointment_time.slice(0, 5);
          line.append(
            patientName(
              row,
              false,
              ticketLabel(row.queue_number, row.service_name) + ' · ' + row.service_name,
            ),
            element('time', time),
          );
          section.append(line);
        } else {
          section.append(element('p', '—', 'queue-line'));
        }
      }
      container.append(section);
    }
    if (!services.size)
      container.append(
        element('p', 'No patients are currently waiting or being served.', 'empty-state'),
      );
  }

  function render() {
    byId('appointments').replaceChildren();
    for (const appointment of rows) {
      const row = document.createElement('tr');
      cell(row, '').append(patientName(appointment, true));
      cell(row, appointment.service_name).append(element('small', appointment.doctor_name));
      cell(row, appointment.appointment_time.slice(0, 5));
      const status =
        appointment.status === 'CHECKED_IN'
          ? appointment.queue_status || appointment.status
          : appointment.status;
      cell(row, '').append(
        element('span', labels[status] || status, 'status-pill status-' + status.toLowerCase()),
      );
      const label = ticketLabel(appointment.queue_number, appointment.service_name);
      const ticketCell = cell(row, '');
      if (appointment.queue_number) {
        const badge = element('span', label, 'roster-ticket');
        badge.dataset.prefix = label.split('-')[0];
        ticketCell.append(badge);
      } else {
        ticketCell.textContent = label;
      }
      const caption = element('span', 'Ticket ', 'mobile-caption');
      caption.setAttribute('aria-hidden', 'true');
      ticketCell.prepend(caption);
      if (checkInView) {
        const actions = cell(row, '');
        actions.className = 'actions';
        if (
          checkInView &&
          appointment.status === 'BOOKED' &&
          appointment.appointment_date === today() &&
          !appointment.ticket_id
        ) {
          actions.append('Awaiting ticket');
        } else if (
          checkInView &&
          appointment.status === 'BOOKED' &&
          appointment.appointment_date === today() &&
          appointment.queue_status === 'WAITING'
        ) {
          const button = document.createElement('button');
          button.type = 'button';
          button.disabled = busy;
          button.textContent = 'Check in';
          button.setAttribute('aria-label', `Check in ${appointment.full_name}`);
          button.addEventListener('click', () =>
            checkIn(appointment.appointment_id, appointment.service_name),
          );
          actions.append(button);
        }
      }
      byId('appointments').append(row);
    }
    const status = byId('status').value;
    const filterCount = [byId('service').value, byId('doctor').value, status].filter(
      Boolean,
    ).length;
    const filterText = byId('filterLabel');
    filterText.textContent =
      filterCount === 1 && status
        ? 'Filters · ' + labels[status]
        : filterCount
          ? 'Filters (' + filterCount + ')'
          : 'Filters';
    byId('empty').hidden = rows.length > 0;
    byId('resultCount').textContent =
      view === 'dashboard'
        ? `Showing ${rows.length} of ${dayAppointments.length} appointments`
        : `${rows.length} appointment${rows.length === 1 ? '' : 's'} shown`;
    const arrival = checkInView && rows.find((row) => row.status === 'BOOKED');
    byId('arrivalBrief').hidden = !arrival;
    if (arrival) {
      byId('arrivalName').textContent = arrival.full_name;
      byId('arrivalTime').textContent = arrival.appointment_time.slice(0, 5);
      byId('arrivalInfo').textContent = [
        arrival.booking_reference,
        arrival.service_name,
        arrival.doctor_name,
      ].join(' · ');
    }
  }
  function loadOptions(date, appointments) {
    for (const [id, key] of [
      ['doctor', 'doctor_id'],
      ['service', 'service_id'],
    ]) {
      const select = byId(id);
      const selected = optionDate === date ? select.value : '';
      select.replaceChildren();
      option(select, '', id === 'doctor' ? 'All doctors' : 'All services');
      const seen = new Set();
      for (const appointment of appointments)
        if (!seen.has(appointment[key])) {
          seen.add(appointment[key]);
          option(
            select,
            appointment[key],
            id === 'doctor' ? appointment.doctor_name : appointment.service_name,
          );
        }
      select.value = [...select.options].some((choice) => choice.value === selected)
        ? selected
        : '';
    }
    optionDate = date;
  }
  async function load() {
    const date = byId('date').value || today();
    byId('date').value = date;
    const dateQuery = '?date=' + encodeURIComponent(date);
    const [data, summary, current] = await Promise.all([
      request('/api/admin/appointments' + dateQuery),
      request('/api/admin/dashboard/summary' + dateQuery),
      view === 'dashboard' && date !== today() ? request('/api/admin/appointments') : null,
    ]);
    dayAppointments = data.appointments;
    loadOptions(date, dayAppointments);
    for (const [element, key] of Object.entries(summaryCounts))
      byId(element).textContent = summary.summary[key];
    AdminUI.displayDate(date);
    if (view === 'dashboard') {
      byId('roster-title').textContent = date === today() ? 'Today’s appointments' : 'Appointments';
      document.querySelector('.metrics dt').lastChild.textContent =
        date === today() ? 'Today’s appointments' : 'Appointments';
      renderQueue(current ? current.appointments : dayAppointments);
    }
    applyFilters();
  }
  function applyFilters() {
    const query = byId('search').value.trim().toLowerCase();
    const doctor = byId('doctor').value;
    const service = byId('service').value;
    const status = byId('status').value;
    rows = dayAppointments.filter(
      (row) =>
        (!query ||
          row.full_name.toLowerCase().includes(query) ||
          row.booking_reference.toLowerCase().includes(query) ||
          String(row.appointment_id) === query) &&
        (!doctor || String(row.doctor_id) === doctor) &&
        (!service || String(row.service_id) === service) &&
        (!status || row.status === status),
    );
    render();
  }
  async function refresh() {
    if (busy) return;
    setBusy(true);
    try {
      if (!authorized) {
        authorized = await authorize();
        if (!authorized) return;
      }
      await load();
      message('Appointments are up to date.');
    } catch (error) {
      dayAppointments = [];
      rows = [];
      byId('queueGroups').replaceChildren();
      render();
      for (const id of Object.keys(summaryCounts)) byId(id).textContent = '—';
      message(error.message, true);
    } finally {
      setBusy(false);
    }
  }
  async function checkIn(id, serviceName) {
    if (busy) return;
    setBusy(true);
    let saved = false;
    try {
      const { ticket } = await request(`/api/admin/appointments/${id}/check-in`, {
        method: 'POST',
      });
      saved = true;
      dayAppointments = dayAppointments.map((row) =>
        row.appointment_id === id
          ? { ...row, status: 'CHECKED_IN', queue_number: ticket.queue_number }
          : row,
      );
      applyFilters();
      await load();
      message(
        `Ticket ${ticketLabel(ticket.queue_number, serviceName)} approved. Open Queue Management to call the patient.`,
      );
    } catch (error) {
      message(saved ? `Check-in was saved; refresh failed: ${error.message}` : error.message, true);
    } finally {
      setBusy(false);
    }
  }
  byId('search').addEventListener('input', applyFilters);
  byId('toggleFilters').addEventListener('click', () => {
    const controls = byId('filterControls');
    controls.hidden = !controls.hidden;
    byId('toggleFilters').setAttribute('aria-expanded', String(!controls.hidden));
  });
  byId('filters').addEventListener('submit', (event) => {
    event.preventDefault();
    refresh();
  });
  byId('closeDetails').addEventListener('click', () => byId('details').close());
  refresh();
})();
