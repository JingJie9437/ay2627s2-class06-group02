// The API supplies fictional samples. Check-in still changes browser memory only.
const rowsElement = document.getElementById('appointments');
const searchElement = document.getElementById('search');
const serviceFilter = document.getElementById('service-filter');
const messageElement = document.getElementById('message');
const resetButton = document.getElementById('refresh');
const appointmentsPanel = document.querySelector('.appointments-panel');
const appointmentSummary = document.getElementById('appointment-summary');
const totalCount = document.getElementById('appointment-total');
const awaitingCount = document.getElementById('appointment-awaiting');
const checkedInCount = document.getElementById('appointment-checked-in');
let appointments = null;
let loading = false;

function renderServices() {
  serviceFilter.replaceChildren();
  const all = document.createElement('option');
  all.value = '';
  all.textContent = 'All services';
  serviceFilter.append(all);
  for (const service of new Set(appointments.map((appointment) => appointment.service))) {
    const option = document.createElement('option');
    option.value = service;
    option.textContent = service;
    serviceFilter.append(option);
  }
}

function renderAppointments() {
  if (appointments === null) return;
  const checkedIn = appointments.filter((appointment) => appointment.queue).length;
  totalCount.textContent = appointments.length;
  awaitingCount.textContent = appointments.length - checkedIn;
  checkedInCount.textContent = checkedIn;
  appointmentSummary.hidden = false;

  rowsElement.replaceChildren();
  const query = searchElement.value.trim().toLowerCase();
  const appointmentReference = query.match(/^#?(\d+)$/);
  const visible = appointments.filter((appointment) => {
    const matchesSearch = appointmentReference
      ? appointment.id === Number(appointmentReference[1])
      : appointment.patient.toLowerCase().includes(query);
    const matchesService = !serviceFilter.value || appointment.service === serviceFilter.value;
    return matchesSearch && matchesService;
  });
  document.getElementById('empty').hidden = visible.length > 0;

  for (const appointment of visible) {
    const row = document.createElement('tr');
    const values = [
      `#${appointment.id}`,
      appointment.patient,
      appointment.doctor,
      appointment.service,
      appointment.time,
      appointment.queue ? 'CHECKED IN' : 'BOOKED',
      appointment.queue || 'Not issued',
    ];
    for (const [index, value] of values.entries()) {
      const cell = document.createElement('td');
      if (index === 5) {
        const badge = document.createElement('span');
        badge.className = appointment.queue ? 'status-pill' : 'status-pill status-booked';
        badge.textContent = value;
        cell.append(badge);
      } else cell.textContent = value;
      row.append(cell);
    }
    const action = document.createElement('td');
    if (appointment.queue) action.textContent = 'Ticket issued (demo)';
    else {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Check in';
      button.disabled = loading;
      button.setAttribute('aria-label', `Check in ${appointment.patient}`);
      button.addEventListener('click', () => {
        // Page-local simulation; this is not a real ticket allocation service.
        if (loading || appointment.queue) return;
        const next = appointments.filter((item) => item.queue).length + 1;
        appointment.queue = `Q-${String(next).padStart(3, '0')}`;
        messageElement.dataset.error = 'false';
        messageElement.textContent = `Demo check-in complete: ${appointment.patient}, queue ${appointment.queue}.`;
        renderAppointments();
      });
      action.append(button);
    }
    row.append(action);
    rowsElement.append(row);
  }
}

async function resetDemo() {
  if (loading) return;
  loading = true;
  resetButton.disabled = true;
  searchElement.disabled = true;
  serviceFilter.disabled = true;
  appointmentsPanel.setAttribute('aria-busy', 'true');
  renderAppointments();
  messageElement.dataset.error = 'false';
  messageElement.textContent = 'Loading sample appointments…';
  try {
    const response = await fetch('/api/appointments');
    if (!response.ok) throw new Error('The sample API is unavailable.');
    const data = await response.json();
    if (
      !Array.isArray(data.appointments) ||
      !data.appointments.every(
        (row) =>
          row &&
          Number.isInteger(row.id) &&
          ['patient', 'doctor', 'service', 'time'].every((key) => typeof row[key] === 'string'),
      )
    ) {
      throw new Error('The sample API returned an unexpected response.');
    }
    appointments = data.appointments.map(({ id, patient, doctor, service, time }) => ({
      id,
      patient,
      doctor,
      service,
      time,
    }));
    searchElement.value = '';
    renderServices();
    messageElement.textContent = appointments.length
      ? 'Sample appointments loaded from the API.'
      : 'The sample API returned no appointments.';
  } catch {
    messageElement.dataset.error = 'true';
    messageElement.textContent =
      appointments === null
        ? 'Unable to load appointments. Start the demo server, then select Reset demo data to retry.'
        : 'Unable to reset demo data. Your current appointments and check-ins are still here. Select Reset demo data to retry.';
  } finally {
    loading = false;
    resetButton.disabled = false;
    searchElement.disabled = appointments === null;
    serviceFilter.disabled = appointments === null;
    renderAppointments();
    appointmentsPanel.setAttribute('aria-busy', 'false');
  }
}

searchElement.addEventListener('input', renderAppointments);
serviceFilter.addEventListener('change', renderAppointments);
resetButton.addEventListener('click', resetDemo);
resetDemo();
