const rowsElement = document.getElementById('appointments');
const messageElement = document.getElementById('message');
const searchElement = document.getElementById('search');
const refreshButton = document.getElementById('refresh');
let appointments = [];
let busy = false;

function showMessage(text, error = false) {
  messageElement.textContent = text;
  messageElement.dataset.error = String(error);
}

async function request(url, options = {}) {
  // Matches Ryan's auth-session.js at 3ea18e2; the server verifies identity and role.
  const token = localStorage.getItem('qnextToken');
  if (!token) throw new Error('Please sign in with your staff account to check in patients.');
  const response = await fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Unable to complete this request.');
  return data;
}

function renderAppointments() {
  rowsElement.replaceChildren();
  const search = searchElement.value.trim().toLowerCase();
  const visible = appointments.filter((appointment) =>
    `${appointment.appointment_id} ${appointment.full_name}`.toLowerCase().includes(search),
  );
  document.getElementById('empty').hidden = visible.length > 0;
  for (const appointment of visible) {
    const row = document.createElement('tr');
    const values = [
      `#${appointment.appointment_id}`,
      appointment.full_name,
      `#${appointment.doctor_id}`,
      appointment.service_name,
      appointment.appointment_time.slice(0, 5),
      appointment.status.replaceAll('_', ' '),
      appointment.queue_number
        ? `Q-${String(appointment.queue_number).padStart(3, '0')}`
        : 'Not issued',
    ];
    for (const value of values) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    const action = document.createElement('td');
    if (appointment.status === 'BOOKED') {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Check in';
      button.setAttribute('aria-label', `Check in ${appointment.full_name}`);
      button.disabled = busy;
      button.addEventListener('click', () => checkIn(appointment.appointment_id));
      action.append(button);
    } else {
      action.textContent = appointment.queue_number ? 'Ticket issued' : 'Unavailable';
    }
    row.append(action);
    rowsElement.append(row);
  }
}

async function loadAppointments() {
  const data = await request('/api/admin/check-in/appointments');
  appointments = data.appointments;
  renderAppointments();
}

async function refresh() {
  if (busy) return;
  busy = true;
  refreshButton.disabled = true;
  renderAppointments();
  try {
    await loadAppointments();
    showMessage(appointments.length ? 'Appointments are up to date.' : 'No appointments today.');
  } catch (error) {
    appointments = [];
    rowsElement.replaceChildren();
    document.getElementById('empty').hidden = true;
    showMessage(error.message, true);
  } finally {
    busy = false;
    refreshButton.disabled = false;
    // Preserve the error's empty state when loading failed.
    if (messageElement.dataset.error !== 'true') renderAppointments();
  }
}

async function checkIn(id) {
  if (busy) return;
  busy = true;
  refreshButton.disabled = true;
  renderAppointments();
  try {
    const { ticket } = await request(`/api/appointments/${id}/check-in`, { method: 'POST' });
    // Update immediately: a refresh failure must not suggest check-in failed.
    appointments = appointments.map((appointment) =>
      appointment.appointment_id === id
        ? { ...appointment, status: 'CHECKED_IN', queue_number: ticket.queue_number }
        : appointment,
    );
    showMessage(
      `Patient checked in. Service #${ticket.service_id}, doctor #${ticket.doctor_id}, queue Q-${String(ticket.queue_number).padStart(3, '0')}.`,
    );
  } catch (error) {
    showMessage(error.message, true);
    // A second receptionist may already have checked in the same patient.
    try {
      await loadAppointments();
    } catch {
      /* Keep the original actionable message. */
    }
  } finally {
    busy = false;
    refreshButton.disabled = false;
    renderAppointments();
  }
}

searchElement.addEventListener('input', renderAppointments);
refreshButton.addEventListener('click', refresh);
refresh();
