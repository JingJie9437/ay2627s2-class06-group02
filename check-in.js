// Use the saved queue number to identify checked-in appointments in either demo mode.
const rowsElement = document.getElementById('appointments');
const searchElement = document.getElementById('search');
const serviceFilter = document.getElementById('service-filter');
const doctorFilter = document.getElementById('doctor-filter');
const statusFilter = document.getElementById('status-filter');
const messageElement = document.getElementById('message');
const resetButton = document.getElementById('refresh');
const refreshLabel = document.getElementById('refresh-label');
const queueNote = document.getElementById('queue-note');
const appointmentsPanel = document.querySelector('[aria-labelledby="appointments-heading"]');
const queuePanel = document.getElementById('queue-panel');
const queueService = document.getElementById('queue-service');
const appointmentSummary = document.getElementById('appointment-summary');
const totalCount = document.getElementById('appointment-total');
const awaitingCount = document.getElementById('appointment-awaiting');
const checkedInCount = document.getElementById('appointment-checked-in');
let appointments = null;
let loading = false;
let databaseCheckIn = false;
const statusLabels = { booked: 'BOOKED', 'checked-in': 'CHECKED IN', called: 'CALLED', completed: 'COMPLETED' };

function visitStatus(appointment) {
  if (!appointment.queue) return 'booked';
  if (appointment.queueStatus === 'CALLED') return 'called';
  if (appointment.queueStatus === 'COMPLETED') return 'completed';
  return 'checked-in';
}

function renderFilterOptions(filter, allLabel, choices) {
  const previousValue = filter.value;
  filter.replaceChildren(new Option(allLabel, ''));
  for (const choice of new Set(choices)) {
    filter.add(new Option(choice, choice));
  }
  if (databaseCheckIn && choices.includes(previousValue)) {
    filter.value = previousValue;
  }
}

function renderAppointments() {
  if (appointments === null) return;
  renderQueue();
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
    const matchesDoctor = !doctorFilter.value || appointment.doctor === doctorFilter.value;
    const status = visitStatus(appointment);
    const matchesStatus = !statusFilter.value || status === statusFilter.value;
    return matchesSearch && matchesService && matchesDoctor && matchesStatus;
  });
  document.getElementById('empty').hidden = visible.length > 0;

  for (const appointment of visible) {
    const status = visitStatus(appointment);
    const row = document.createElement('tr');
    const values = [
      `#${appointment.id}`,
      appointment.patient,
      appointment.doctor,
      appointment.service,
      appointment.time,
      statusLabels[status],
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
    if (status === 'booked') {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Check in';
      button.disabled = loading;
      button.addEventListener('click', () => checkIn(appointment));
      button.setAttribute('aria-label', `Check in ${appointment.patient}`);
      action.append(button);
    } else {
      action.textContent = { 'checked-in': 'Checked in', called: 'Patient called', completed: 'Visit complete' }[status];
    }
    row.append(action);
    rowsElement.append(row);
  }
}

function renderQueue() {
  const visits = appointments.filter((row) => row.service === queueService.value);
  const active = visits.find((row) => visitStatus(row) === 'called');
  const next = visits.filter((row) => visitStatus(row) === 'checked-in')
    .sort((a, b) => Number(a.queue.slice(2)) - Number(b.queue.slice(2)))[0];
  document.getElementById('current-visit').textContent = active ? `${active.queue} · ${active.patient}` : 'No active visit';
  document.getElementById('next-visit').textContent = next ? `${next.queue} · ${next.patient}` : 'No patients waiting';
  const call = document.getElementById('call-next');
  const complete = document.getElementById('finish-visit');
  queueService.disabled = loading || !queueService.options.length;
  call.disabled = loading || Boolean(active) || !next;
  complete.disabled = loading || !active;
  call.onclick = () => updateQueue(next, 'call-next');
  complete.onclick = () => updateQueue(active, 'complete');
}

function showReceptionView() {
  const queue = location.hash === '#queue';
  queuePanel.hidden = !queue;
  appointmentsPanel.hidden = queue;
  const heading = document.querySelector('main h1');
  heading.textContent = queue ? 'Queue management' : 'Patient check-in';
  document.title = heading.textContent + ' | QNext';
  heading.nextElementSibling.textContent = queue
    ? 'Call the next patient and complete the current visit for each service.'
    : "Confirm arrival and issue a queue number for today's appointment.";
  const arrivalsLink = document.getElementById('arrivals-link');
  const queueLink = document.getElementById('queue-link');
  (queue ? arrivalsLink : queueLink).removeAttribute('aria-current');
  (queue ? queueLink : arrivalsLink).setAttribute('aria-current', 'page');
}

function setLoading(busy) {
  loading = busy;
  resetButton.disabled = busy;
  searchElement.disabled = busy || appointments === null;
  serviceFilter.disabled = busy || appointments === null;
  doctorFilter.disabled = busy || appointments === null;
  statusFilter.disabled = busy || appointments === null;
  appointmentsPanel.setAttribute('aria-busy', String(busy));
  renderAppointments();
}

async function checkIn(appointment) {
  if (loading || appointment.queue) return;
  messageElement.dataset.error = 'false';
  if (!databaseCheckIn) {
    const next = appointments.filter((item) => item.queue).length + 1;
    appointment.queue = `Q-${String(next).padStart(3, '0')}`;
    messageElement.textContent = `Demo check-in complete: ${appointment.patient}, queue ${appointment.queue}.`;
    renderAppointments();
    return;
  }

  setLoading(true);
  messageElement.textContent = `Checking in ${appointment.patient}…`;
  try {
    const response = await fetch(`/api/appointments/${appointment.id}/check-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Unable to check in. Please try again.');
    if (typeof data.queue !== 'string')
      throw new Error('The server did not return a queue number.');
    appointment.queue = data.queue;
    messageElement.textContent = `Check-in saved: ${appointment.patient}, queue ${appointment.queue}.`;
  } catch (error) {
    messageElement.dataset.error = 'true';
    messageElement.textContent =
      error instanceof TypeError ? 'Unable to connect. Please try again.' : error.message;
  } finally {
    setLoading(false);
  }
}

async function loadAppointments() {
  if (loading) return;
  setLoading(true);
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
          ['patient', 'doctor', 'service', 'time'].every((key) => typeof row[key] === 'string') &&
          (row.queue === undefined || typeof row.queue === 'string'),
      )
    ) {
      throw new Error('The sample API returned an unexpected response.');
    }
    databaseCheckIn = data.checkInMode === 'database';
    appointments = data.appointments.map(({ id, patient, doctor, service, time, queue, queueStatus }) => ({
      id,
      patient,
      doctor,
      service,
      time,
      queue,
      queueStatus,
    }));
    if (!databaseCheckIn) {
      searchElement.value = '';
      statusFilter.value = '';
    }
    renderFilterOptions(serviceFilter, 'All services', appointments.map((row) => row.service));
    const previousService = queueService.value;
    const services = [...new Set(appointments.map((row) => row.service))];
    queueService.replaceChildren(...services.map((name) => new Option(name, name)));
    if (services.includes(previousService)) queueService.value = previousService;
    renderFilterOptions(doctorFilter, 'All doctors', appointments.map((row) => row.doctor));
    refreshLabel.textContent = databaseCheckIn ? 'Refresh appointments' : 'Reset demo data';
    queueNote.textContent = databaseCheckIn
      ? 'Queue numbers are issued per service. Check-ins are saved until the demo server restarts.'
      : 'Queue numbers are simulated and reset when the page reloads.';
    messageElement.textContent = appointments.length
      ? 'Sample appointments loaded from the API.'
      : 'The sample API returned no appointments.';
  } catch {
    messageElement.dataset.error = 'true';
    messageElement.textContent =
      appointments === null
        ? 'Unable to load appointments. Start the demo server, then select Reset demo data to retry.'
        : 'Unable to reload appointments. Your current list and check-ins are still here. Try again.';
  } finally {
    setLoading(false);
  }
}

async function updateQueue(appointment, action) {
  if (loading) return;
  setLoading(true);
  messageElement.dataset.error = 'false';
  try {
    let queueStatus = action === 'call-next' ? 'CALLED' : 'COMPLETED';
    if (databaseCheckIn) {
      const response = await fetch(`/api/appointments/${appointment.id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to update the queue.');
      queueStatus = data.queueStatus;
    }
    appointment.queueStatus = queueStatus;
    messageElement.textContent = `${appointment.queue} · ${appointment.patient} · ${queueStatus.toLowerCase()}.`;
  } catch (error) {
    messageElement.dataset.error = 'true';
    messageElement.textContent = `${error.message} Refresh appointments to see the latest queue.`;
  } finally {
    setLoading(false);
  }
}

searchElement.addEventListener('input', renderAppointments);
serviceFilter.addEventListener('change', renderAppointments);
doctorFilter.addEventListener('change', renderAppointments);
statusFilter.addEventListener('change', renderAppointments);
resetButton.addEventListener('click', loadAppointments);
queueService.addEventListener('change', renderQueue);
window.addEventListener('hashchange', showReceptionView);
showReceptionView();
loadAppointments();
