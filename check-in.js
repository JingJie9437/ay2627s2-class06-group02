// Fictional examples for a frontend-only prototype. No API or persistence.
const sampleAppointments = [
  {
    id: 1,
    patient: 'Alex Tan',
    doctor: 'Dr Lim Wei Han',
    service: 'General consultation',
    time: '09:00',
  },
  {
    id: 2,
    patient: 'Sam Lee',
    doctor: 'Dr Lim Wei Han',
    service: 'General consultation',
    time: '09:30',
  },
  {
    id: 3,
    patient: 'Jamie Ong',
    doctor: 'Dr Sarah Lee',
    service: 'Health screening',
    time: '10:00',
  },
];

const rowsElement = document.getElementById('appointments');
const searchElement = document.getElementById('search');
const serviceFilter = document.getElementById('service-filter');
const messageElement = document.getElementById('message');
let appointments;

for (const service of new Set(sampleAppointments.map((appointment) => appointment.service))) {
  const option = document.createElement('option');
  option.value = service;
  option.textContent = service;
  serviceFilter.append(option);
}

function renderAppointments() {
  rowsElement.replaceChildren();
  const query = searchElement.value.trim().toLowerCase();
  const visible = appointments.filter((appointment) => {
    const matchesSearch = `${appointment.id} ${appointment.patient}`.toLowerCase().includes(query);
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
      button.setAttribute('aria-label', `Check in ${appointment.patient}`);
      button.addEventListener('click', () => {
        // Page-local simulation; this is not a real ticket allocation service.
        if (appointment.queue) return;
        const next = appointments.filter((item) => item.queue).length + 1;
        appointment.queue = `Q-${String(next).padStart(3, '0')}`;
        messageElement.textContent = `Demo check-in complete: ${appointment.patient}, queue ${appointment.queue}.`;
        renderAppointments();
      });
      action.append(button);
    }
    row.append(action);
    rowsElement.append(row);
  }
}

function resetDemo() {
  appointments = sampleAppointments.map((appointment) => ({ ...appointment }));
  searchElement.value = '';
  serviceFilter.value = '';
  messageElement.textContent = 'Sample appointments are ready.';
  renderAppointments();
}

searchElement.addEventListener('input', renderAppointments);
serviceFilter.addEventListener('change', renderAppointments);
document.getElementById('refresh').addEventListener('click', resetDemo);
resetDemo();
