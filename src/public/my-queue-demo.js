const searchParams = new URLSearchParams(window.location.search);
const requestedStatus = searchParams.get('status') || 'WAITING';
const status =
  ['WAITING', 'CALLED', 'COMPLETED'].find(
    (candidate) => candidate === requestedStatus.toUpperCase(),
  ) || 'WAITING';

const statusLabels = {
  WAITING: 'Waiting',
  CALLED: 'Currently Called',
  COMPLETED: 'Complete',
};

function getClinicDate() {
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Singapore',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(dateParts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

const date = new Date(`${getClinicDate()}T12:00:00`);
document.getElementById('queueDate').textContent = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
}).format(date);

document.getElementById('ticketStatus').textContent = statusLabels[status];
document.getElementById('ticketStatus').className = `ticket-status status-${status.toLowerCase()}`;
document.getElementById('statusSummary').textContent = statusLabels[status];

if (status === 'CALLED') {
  document.getElementById('nowCalling').textContent = 'Q-015';
  document.getElementById('estimatedWait').textContent = 'Please proceed';
  document.getElementById('messageText').textContent =
    'Your number has been called. Please proceed to the consultation area.';
} else if (status === 'COMPLETED') {
  document.getElementById('nowCalling').textContent = 'No number called';
  document.getElementById('estimatedWait').textContent = 'Complete';
  document.getElementById('messageText').textContent =
    'Your queue visit is complete. Thank you for visiting Rivermede Medical Clinic.';
} else {
  document.getElementById('nowCalling').textContent = 'Q-012';
  document.getElementById('estimatedWait').textContent = '~45 minutes';
  document.getElementById('messageText').textContent =
    'There are 3 tickets ahead of you. Please remain in the clinic and listen for your queue number.';
}

document.querySelectorAll('[data-demo-status]').forEach((link) => {
  if (link.dataset.demoStatus === status) link.setAttribute('aria-current', 'true');
  else link.removeAttribute('aria-current');
});
