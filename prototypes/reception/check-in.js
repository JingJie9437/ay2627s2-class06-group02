const brandIcon = document.createElement('link');
brandIcon.rel = 'icon';
brandIcon.type = 'image/svg+xml';
const brandSvg = document.querySelector('.brand-symbol');
brandIcon.href =
  'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(brandSvg));
document.head.append(brandIcon);

// Use the saved queue number to identify checked-in appointments in either demo mode.
const rowsElement = document.getElementById('appointments');
const searchElement = document.getElementById('search');
const serviceFilter = document.getElementById('service-filter');
const doctorFilter = document.getElementById('doctor-filter');
const statusFilter = document.getElementById('status-filter');
const messageElement = document.getElementById('message');
const appointmentsPanel = document.querySelector('[aria-labelledby="appointments-heading"]');
const queuePanel = document.getElementById('queue-panel');
const roomTemplate = document.getElementById('room-queue-template');
const appointmentSummary = document.getElementById('appointment-summary');
const totalCount = document.getElementById('appointment-total');
const waitingCount = document.getElementById('appointment-waiting');
const completedCount = document.getElementById('appointment-completed');
const checkedInCount = document.getElementById('appointment-checked-in');
const columnLabels = Array.from(
  appointmentsPanel.querySelectorAll('th'),
  (header) => header.textContent,
);
document.getElementById('clinic-date').textContent = new Intl.DateTimeFormat('en-SG', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Singapore',
}).format(new Date());
let appointments = null;
let loading = false;
let databaseCheckIn = false;
const statusLabels = {
  booked: 'Booked',
  pending: 'Awaiting approval',
  'checked-in': 'Checked in',
  called: 'Called',
  completed: 'Completed',
};

function visitStatus(appointment) {
  if (!appointment.queue) return 'booked';
  if (appointment.queueStatus === 'PENDING_APPROVAL') return 'pending';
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
  if (choices.includes(previousValue)) {
    filter.value = previousValue;
  }
}

function updateCount(element, count) {
  if (element.textContent === String(count)) return;
  element.textContent = count;
}

function patientInitials(patient) {
  const names = patient.trim().split(/\s+/);
  return (names[0].charAt(0) + (names.length > 1 ? names.at(-1).charAt(0) : '')).toUpperCase();
}

function ticketBadge(number) {
  const badge = document.createElement('strong');
  badge.className = 'queue-ticket';
  badge.textContent = number;
  return badge;
}

function renderAppointments() {
  if (appointments === null) return;
  renderQueue();
  renderServiceBoard();
  const nextArrival = appointments
    .filter((visit) => ['booked', 'pending'].includes(visitStatus(visit)))
    .sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id)[0];
  const arrivalTime = document.getElementById('arrival-time');
  arrivalTime.hidden = !nextArrival;
  arrivalTime.textContent = nextArrival?.time || '';
  document.getElementById('arrival-patient').textContent =
    nextArrival?.patient ||
    (appointments.length ? 'All scheduled patients have checked in' : 'No appointments scheduled');
  document.getElementById('arrival-details').textContent = nextArrival
    ? `Appointment #${nextArrival.id} · ${nextArrival.service} · ${nextArrival.doctor}`
    : '';
  document.getElementById('arrival-brief').hidden = false;
  const checkedIn = appointments.filter(
    (visit) => visit.queue && visitStatus(visit) !== 'pending',
  ).length;
  updateCount(totalCount, appointments.length);
  updateCount(waitingCount, appointments.filter((row) => visitStatus(row) === 'checked-in').length);
  updateCount(
    completedCount,
    appointments.filter((row) => visitStatus(row) === 'completed').length,
  );
  updateCount(checkedInCount, checkedIn);
  appointmentSummary.hidden = document.body.dataset.view === 'queue';

  rowsElement.replaceChildren();
  const appliedFilters = [serviceFilter, doctorFilter, statusFilter].filter(
    (filter) => filter.value,
  ).length;
  document.getElementById('filter-caption').textContent = appliedFilters
    ? `Filters (${appliedFilters})`
    : 'Filters';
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
  document.getElementById('results-count').textContent =
    `Showing ${visible.length} of ${appointments.length} appointments`;

  for (const appointment of visible) {
    const status = visitStatus(appointment);
    const row = document.createElement('tr');
    row.dataset.id = appointment.id;
    row.dataset.status = status;
    const cell = () => {
      const td = row.insertCell();
      td.dataset.label = columnLabels[td.cellIndex];
      return td;
    };
    const patientCell = cell();
    const identity = document.createElement('div');
    identity.className = 'patient-identity';
    const initials = document.createElement('span');
    initials.className = 'patient-initials';
    initials.setAttribute('aria-hidden', 'true');
    initials.textContent = patientInitials(appointment.patient);
    const patientName = document.createElement('strong');
    patientName.textContent = appointment.patient;
    const reference = document.createElement('small');
    reference.textContent = `Appointment #${appointment.id}`;
    const patientInfo = document.createElement('div');
    patientInfo.append(patientName, reference);
    identity.append(initials, patientInfo);
    patientCell.append(identity);

    const service = cell();
    const doctor = document.createElement('small');
    doctor.textContent = `${appointment.doctor} · Room ${appointment.room}`;
    service.append(appointment.service, doctor);
    cell().textContent = appointment.time;
    const badge = document.createElement('span');
    badge.className = `status-pill status-${status}`;
    badge.textContent = statusLabels[status];
    cell().append(badge);
    cell().append(appointment.queue ? ticketBadge(appointment.queue) : 'Not issued');
    const action = document.createElement('td');
    action.dataset.label = 'Action';
    if (status === 'pending') {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Approve ticket';
      button.disabled = loading;
      button.addEventListener('click', () => approveTicket(appointment));
      button.setAttribute('aria-label', `Approve ticket for ${appointment.patient}`);
      action.append(button);
    } else {
      action.textContent = {
        booked: 'Awaiting ticket',
        'checked-in': 'Ticket approved',
        called: 'Patient called',
        completed: 'Visit complete',
      }[status];
    }
    row.append(action);
    rowsElement.append(row);
  }
}

function renderTicket(ticket, visit, emptyLabel) {
  const number = visit ? ticketBadge(visit.queue) : document.createElement('strong');
  number.classList.add(visit ? 'ticket-number' : 'ticket-empty');
  if (!visit) number.textContent = emptyLabel;
  ticket.replaceChildren(number);
  if (visit) {
    const patient = document.createElement('span');
    patient.className = 'ticket-name';
    patient.textContent = `${visit.patient} · ${visit.doctor}`;
    ticket.append(patient);
  }
}

function roomQueue(name) {
  const visits = appointments.filter((row) => row.room === name);
  const active = visits.filter((row) => visitStatus(row) === 'called');
  const waiting = visits
    .filter((row) => visitStatus(row) === 'checked-in')
    .sort((a, b) => Number(a.queue.split('-')[1]) - Number(b.queue.split('-')[1]));
  const busyDoctors = new Set(
    appointments
      .filter((row) => visitStatus(row) === 'called')
      .map((row) => row.doctorId ?? row.doctor),
  );
  const next =
    !active.length && waiting.find((row) => !busyDoctors.has(row.doctorId ?? row.doctor));
  return { active, waiting, next };
}

function queuePreview(visit) {
  const card = document.createElement('div');
  card.className = 'queue-preview-patient';
  const avatar = document.createElement('span');
  avatar.className = 'patient-initials';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = patientInitials(visit.patient);
  const info = document.createElement('div');
  const patient = document.createElement('strong');
  patient.textContent = visit.patient;
  const metadata = document.createElement('small');
  metadata.textContent = `#${visit.id} · ${visit.service}`;
  info.append(patient, metadata);
  const time = document.createElement('time');
  time.textContent = visit.time;
  card.append(avatar, info, time);
  return card;
}

function renderServiceBoard() {
  const rooms = [...new Set(appointments.map((row) => row.room))].sort();
  const serviceList = document.getElementById('service-load');
  serviceList.replaceChildren();
  for (const name of rooms) {
    const { active, waiting, next } = roomQueue(name);
    const item = document
      .getElementById('queue-preview-template')
      .content.firstElementChild.cloneNode(true);
    item.querySelector('h3').textContent = `Room ${name}`;
    item.querySelector('.preview-count').textContent = `${waiting.length} waiting`;
    const serving = item.querySelector('.preview-serving .preview-people');
    if (active.length) serving.replaceChildren(...active.map(queuePreview));
    const upcoming = next || waiting[0];
    if (upcoming)
      item.querySelector('.preview-next .preview-people').replaceChildren(queuePreview(upcoming));
    serviceList.append(item);
  }
  if (!rooms.length) {
    const empty = document.createElement('li');
    empty.textContent = 'No rooms scheduled today.';
    serviceList.append(empty);
  }
  document.getElementById('service-board').hidden = false;
}

function renderQueue() {
  const rooms = [...new Set(appointments.map((visit) => visit.room))].sort();
  const empty = document.getElementById('no-rooms');
  empty.hidden = rooms.length > 0;
  queuePanel.replaceChildren(empty, ...rooms.map(renderRoom));
}

function renderRoom(name) {
  const card = roomTemplate.content.firstElementChild.cloneNode(true);
  const title = `Room ${name}`;
  card.querySelector('.room-heading').textContent = title;
  card.setAttribute('aria-label', title);
  const { active, waiting, next } = roomQueue(name);
  const current = card.querySelector('[data-field="current-visit"]');
  current.replaceChildren();
  if (!active.length) renderTicket(current, null, 'No active visit');
  for (const visit of active) {
    const row = document.createElement('div');
    row.className = 'active-consultation';
    const details = document.createElement('div');
    details.className = 'ticket-body';
    renderTicket(details, visit);
    const finish = document.createElement('button');
    finish.className = 'ticket-action finish-visit';
    finish.type = 'button';
    finish.textContent = 'Complete visit';
    finish.setAttribute('aria-label', `Complete visit for ${visit.patient}`);
    finish.disabled = loading;
    finish.onclick = () => updateQueue(visit, 'complete');
    row.append(details, finish);
    current.append(row);
  }
  renderTicket(
    card.querySelector('[data-field="next-visit"]'),
    next,
    waiting.length ? 'Waiting for an assigned doctor to finish' : 'No patients waiting',
  );
  updateCount(card.querySelector('[data-field="waiting-count"]'), waiting.length);
  card.querySelector('[data-field="no-waiting"]').hidden = waiting.length > 0;
  const list = card.querySelector('[data-field="waiting-list"]');
  list.replaceChildren();
  for (const visit of waiting) {
    const item = document.createElement('li');
    item.dataset.id = visit.id;
    const ticket = ticketBadge(visit.queue);
    const doctor = document.createElement('small');
    doctor.textContent = visit.doctor;
    item.append(ticket, document.createTextNode(visit.patient), doctor);
    list.append(item);
  }
  const call = card.querySelector('[data-field="call-next"]');
  call.disabled = loading || !next;
  call.onclick = () => updateQueue(next, 'call-next');
  return card;
}

function showReceptionView() {
  const views = {
    dashboard: ['Admin dashboard', 'Today’s appointments and consultation queues at a glance.'],
    arrivals: ['Patient check-in', 'Confirm arrivals and approve existing queue tickets.'],
    queue: [
      'Queue management',
      'Call the next patient and complete the current visit for each room.',
    ],
  };
  const hash = location.hash.slice(1);
  const view = Object.hasOwn(views, hash) ? hash : 'arrivals';
  document.body.dataset.view = view;
  queuePanel.hidden = view !== 'queue';
  appointmentsPanel.hidden = view === 'queue';
  appointmentSummary.hidden = appointments === null || view === 'queue';
  const heading = document.querySelector('main h1');
  const [title, description] = views[view];
  heading.textContent = title;
  heading.nextElementSibling.textContent = description;
  document.title = title + ' | QNext';
  for (const key of Object.keys(views)) {
    const link = document.getElementById(key + '-link');
    if (key === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function setLoading(busy) {
  loading = busy;
  searchElement.disabled = busy || appointments === null;
  serviceFilter.disabled = busy || appointments === null;
  doctorFilter.disabled = busy || appointments === null;
  statusFilter.disabled = busy || appointments === null;
  appointmentsPanel.setAttribute('aria-busy', String(busy));
  renderAppointments();
}

async function approveTicket(appointment) {
  if (loading || visitStatus(appointment) !== 'pending') return;
  messageElement.dataset.error = 'false';
  if (!databaseCheckIn) {
    appointment.queueStatus = 'WAITING';
    messageElement.textContent = `Ticket approved · ${appointment.queue} · ${appointment.patient}`;
    renderAppointments();
    return;
  }

  setLoading(true);
  messageElement.textContent = `Approving ${appointment.queue}…`;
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
    appointment.queueStatus = 'WAITING';
    messageElement.textContent = `Ticket approved · ${appointment.queue} · ${appointment.patient}`;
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
  messageElement.textContent = 'Loading appointments…';
  try {
    const response = await fetch('/api/appointments');
    if (!response.ok) throw new Error('Appointments are unavailable.');
    const data = await response.json();
    if (
      !Array.isArray(data.appointments) ||
      !data.appointments.every(
        (row) =>
          row &&
          Number.isInteger(row.id) &&
          ['patient', 'doctor', 'room', 'service', 'time'].every(
            (key) => typeof row[key] === 'string',
          ) &&
          (row.queue === undefined || typeof row.queue === 'string'),
      )
    ) {
      throw new Error('Unexpected appointment data.');
    }
    databaseCheckIn = data.checkInMode === 'database';
    appointments = data.appointments;
    renderFilterOptions(
      serviceFilter,
      'All services',
      appointments.map((row) => row.service),
    );
    renderFilterOptions(
      doctorFilter,
      'All doctors',
      appointments.map((row) => row.doctor),
    );
    messageElement.textContent = appointments.length ? '' : 'No appointments scheduled for today.';
  } catch {
    messageElement.dataset.error = 'true';
    messageElement.textContent = 'Unable to load appointments. Reload the page to try again.';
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
    messageElement.textContent = `${error.message} Reload the page to see the latest queue.`;
  } finally {
    setLoading(false);
  }
}

const filtersToggle = document.getElementById('filters-toggle');
const filterControls = document.getElementById('filter-controls');
filtersToggle.addEventListener('click', () => {
  filterControls.hidden = !filterControls.hidden;
  filtersToggle.setAttribute('aria-expanded', String(!filterControls.hidden));
});
searchElement.addEventListener('input', renderAppointments);
serviceFilter.addEventListener('change', renderAppointments);
doctorFilter.addEventListener('change', renderAppointments);
statusFilter.addEventListener('change', renderAppointments);
window.addEventListener('hashchange', showReceptionView);
showReceptionView();
loadAppointments();
