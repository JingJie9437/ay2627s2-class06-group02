const refreshButton = document.getElementById('refreshButton');
const queueContent = document.getElementById('queueContent');
const queueMessage = document.getElementById('queueMessage');
const messageText = document.getElementById('messageText');
const lastUpdated = document.getElementById('lastUpdated');
const ticketRoom = document.getElementById('ticketRoom');
let refreshTimer;

function formatQueueDate(dateValue) {
  const date = new Date(`${dateValue}T12:00:00`);
  if (Number.isNaN(date.getTime())) return dateValue;
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function setMessage(message, type) {
  queueMessage.className = `queue-message${type ? ` message-${type}` : ''}`;
  messageText.textContent = message;
}

function renderNoTicket() {
  ticketRoom.hidden = true;
  delete document.querySelector('.queue-pass').dataset.prefix;
  document.getElementById('serviceName').textContent = 'Queue number reserved';
  document.getElementById('ticketNumber').textContent = '—';
  document.getElementById('ticketStatus').textContent = 'Awaiting check-in';
  document.getElementById('ticketStatus').className = 'ticket-status';
  document.getElementById('queueDate').textContent = 'Number appears after check-in';
  document.getElementById('nowCalling').textContent = '—';
  document.getElementById('statusSummary').textContent = 'Awaiting check-in';
  document.getElementById('estimatedWait').textContent = '—';
  setMessage(
    'Your queue number is reserved when you book. Its number and live status will appear here after reception confirms your check-in on the appointment date. Please speak with reception if you have already checked in.',
    'empty',
  );
}

function renderTicket(ticket) {
  const statusLabels = {
    WAITING: 'Waiting',
    CALLED: 'Currently Called',
    COMPLETED: 'Complete',
  };
  const statusLabel = statusLabels[ticket.status];
  if (!statusLabel || !Number.isInteger(Number(ticket.queueNumber))) {
    throw new Error('The queue service returned an invalid ticket');
  }

  ticketRoom.hidden = ticket.status !== 'CALLED' || !ticket.roomNumber;
  ticketRoom.textContent = ticketRoom.hidden ? '' : 'Room ' + ticket.roomNumber;
  const statusClass = ticket.status.toLowerCase();
  document.getElementById('serviceName').textContent = ticket.serviceName;
  const label = window.QNextTicketLabel(ticket.queueNumber, ticket.serviceName);
  document.getElementById('ticketNumber').textContent = label;
  document.querySelector('.queue-pass').dataset.prefix = label.split('-')[0];
  document.getElementById('ticketStatus').textContent = statusLabel;
  document.getElementById('ticketStatus').className = `ticket-status status-${statusClass}`;
  document.getElementById('queueDate').textContent = formatQueueDate(ticket.queueDate);
  document.getElementById('nowCalling').textContent = ticket.nowCalling
    ? window.QNextTicketLabel(ticket.nowCalling, ticket.serviceName)
    : 'No number called';
  document.getElementById('statusSummary').textContent = statusLabel;

  if (ticket.status === 'CALLED') {
    document.getElementById('estimatedWait').textContent = 'Please proceed';
    const destination = ticket.roomNumber ? 'Room ' + ticket.roomNumber : 'the consultation area';
    setMessage(`Your number has been called. Please proceed to ${destination}.`);
  } else if (ticket.status === 'COMPLETED') {
    document.getElementById('estimatedWait').textContent = 'Complete';
    setMessage('Your queue visit is complete. Thank you for visiting Rivermede Medical Clinic.');
  } else {
    document.getElementById('estimatedWait').textContent =
      ticket.estimatedWaitMinutes === null || ticket.estimatedWaitMinutes === undefined
        ? 'Unavailable'
        : `~${ticket.estimatedWaitMinutes} minutes`;
    const ahead = Number(ticket.ticketsAhead);
    setMessage(
      Number.isFinite(ahead)
        ? `There ${ahead === 1 ? 'is' : 'are'} ${ahead} ticket${ahead === 1 ? '' : 's'} ahead of you. Please remain in the clinic and listen for your queue number. Estimated wait time is based on the service duration and may change.`
        : 'Please remain in the clinic and listen for your queue number. Your estimated wait time may change.',
    );
  }
}

async function loadQueue() {
  refreshButton.disabled = true;
  queueContent.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('/api/queue/me', {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    });
    if (response.status === 401) throw new Error('Please sign in to view your queue ticket.');
    if (response.status === 403) throw new Error('This queue page is available to patients only.');
    if (!response.ok) throw new Error('We could not load your queue. Please try again.');

    const result = await response.json();
    if (!result || !Object.prototype.hasOwnProperty.call(result, 'ticket')) {
      throw new Error('The queue service returned an unexpected response.');
    }

    if (result.ticket) renderTicket(result.ticket);
    else renderNoTicket();
    lastUpdated.textContent = `Last updated ${new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date())}`;
  } catch (error) {
    setMessage(error.message || 'We could not load your queue. Please try again.', 'error');
  } finally {
    queueContent.setAttribute('aria-busy', 'false');
    refreshButton.disabled = false;
  }
}

refreshButton.addEventListener('click', loadQueue);
loadQueue();
refreshTimer = window.setInterval(loadQueue, 30000);
window.addEventListener('beforeunload', () => window.clearInterval(refreshTimer), { once: true });
