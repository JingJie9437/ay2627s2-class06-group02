/* global AdminUI */
(() => {
  const { view, byId, message, request, authorize, cell, option, ticketLabel, today } = AdminUI;
  const summaryCounts = {
    totalCount: 'appointments',
    checkedInCount: 'checked_in',
    waitingCount: 'waiting',
    calledCount: 'called',
    completedCount: 'completed',
  };
  let busy = false;
  let authorized = false;
  let rows = [];
  let optionDate;
  byId('date').value = today();
  const checkInView = view === 'check-in';
  if (view !== 'dashboard') {
    const title = checkInView ? 'Patient Check-In' : 'Appointments';
    document.querySelector('h1').textContent = title;
    document.title = title + ' | QNext';
    document.querySelector('.kpis').hidden = true;
    byId('roster-title').textContent = checkInView ? "Today's arrivals" : 'Appointment search';
    byId('date').readOnly = checkInView;
  }
  function setBusy(value) {
    busy = value;
    byId('refresh').disabled = value;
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
      Ticket: ticketLabel(appointment.queue_number),
    })) {
      const term = document.createElement('dt');
      term.textContent = name;
      const description = document.createElement('dd');
      description.textContent = value;
      fields.append(term, description);
    }
    byId('details').showModal();
  }
  function render() {
    byId('appointments').replaceChildren();
    for (const appointment of rows) {
      const row = document.createElement('tr');
      for (const value of [
        appointment.booking_reference,
        appointment.full_name,
        appointment.doctor_name,
        appointment.service_name,
        appointment.appointment_time.slice(0, 5),
        appointment.status.replaceAll('_', ' '),
        ticketLabel(appointment.queue_number),
      ])
        cell(row, value);
      const actions = cell(row, '');
      actions.className = 'actions';
      const view = document.createElement('button');
      view.type = 'button';
      view.disabled = busy;
      view.textContent = 'View';
      view.setAttribute('aria-label', `View ${appointment.booking_reference}`);
      view.addEventListener('click', () => details(appointment));
      actions.append(view);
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
        button.textContent = 'Approve ticket';
        button.setAttribute('aria-label', `Approve ticket for ${appointment.full_name}`);
        button.addEventListener('click', () => checkIn(appointment.appointment_id));
        actions.append(button);
      }
      byId('appointments').append(row);
    }
    byId('empty').hidden = rows.length > 0;
    byId('resultCount').textContent =
      `${rows.length} appointment${rows.length === 1 ? '' : 's'} shown`;
  }
  async function loadOptions(date) {
    const all = await request(`/api/admin/appointments?date=${encodeURIComponent(date)}`);
    for (const [id, key] of [
      ['doctor', 'doctor_id'],
      ['service', 'service_id'],
    ]) {
      const select = byId(id);
      const selected = optionDate === date ? select.value : '';
      select.replaceChildren();
      option(select, '', id === 'doctor' ? 'All doctors' : 'All services');
      const seen = new Set();
      for (const appointment of all.appointments)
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
    await loadOptions(date);
    const params = new URLSearchParams({ date });
    for (const [element, key] of [
      ['search', 'search'],
      ['doctor', 'doctorId'],
      ['service', 'serviceId'],
      ['status', 'status'],
    ]) {
      const value = byId(element).value.trim();
      if (value) params.set(key, value);
    }
    const [data, summary] = await Promise.all([
      request(`/api/admin/appointments?${params}`),
      request(`/api/admin/dashboard/summary?date=${encodeURIComponent(date)}`),
    ]);
    rows = data.appointments;
    for (const [element, key] of Object.entries(summaryCounts))
      byId(element).textContent = summary.summary[key];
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
      rows = [];
      render();
      for (const id of Object.keys(summaryCounts)) byId(id).textContent = '—';
      message(error.message, true);
    } finally {
      setBusy(false);
    }
  }
  async function checkIn(id) {
    if (busy) return;
    setBusy(true);
    let saved = false;
    try {
      const { ticket } = await request(`/api/admin/appointments/${id}/check-in`, {
        method: 'POST',
      });
      saved = true;
      rows = rows.map((row) =>
        row.appointment_id === id
          ? { ...row, status: 'CHECKED_IN', queue_number: ticket.queue_number }
          : row,
      );
      render();
      await load();
      message(
        `Ticket ${ticketLabel(ticket.queue_number)} approved. Open Queue Management to call the patient.`,
      );
    } catch (error) {
      message(saved ? `Check-in was saved; refresh failed: ${error.message}` : error.message, true);
    } finally {
      setBusy(false);
    }
  }
  byId('filters').addEventListener('submit', (event) => {
    event.preventDefault();
    refresh();
  });
  byId('refresh').addEventListener('click', refresh);
  byId('closeDetails').addEventListener('click', () => byId('details').close());
  refresh();
})();
