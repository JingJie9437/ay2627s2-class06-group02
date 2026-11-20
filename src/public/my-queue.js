const refreshButton = document.getElementById('refreshButton');
const queueContent = document.getElementById('queueContent');
const queueMessage = document.getElementById('queueMessage');
const messageText = document.getElementById('messageText');
const lastUpdated = document.getElementById('lastUpdated');
const demoNotice = document.getElementById('demoNotice');
const demoFlowActions = document.getElementById('demoFlowActions');
const startDemoCheckIn = document.getElementById('startDemoCheckIn');
const DEMO_TICKET_KEY = 'qnext-member3-demo-ticket';
let refreshTimer;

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

function formatQueueNumber(number) {
  return `Q-${String(number).padStart(3, '0')}`;
}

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
  document.getElementById('serviceName').textContent = 'No queue ticket yet';
  document.getElementById('ticketNumber').textContent = '—';
  document.getElementById('ticketStatus').textContent = 'No ticket';
  document.getElementById('ticketStatus').className = 'ticket-status';
  document.getElementById('queueDate').textContent = 'Ticket available after check-in';
  document.getElementById('nowCalling').textContent = '—';
  document.getElementById('statusSummary').textContent = 'Not checked in';
  document.getElementById('estimatedWait').textContent = '—';
  setMessage(
    'A queue ticket is issued by clinic staff when you check in for your appointment. Please speak with reception if you have already checked in.',
    'empty',
  );
}

function readDemoTicket() {
  const storedTicket = window.sessionStorage.getItem(DEMO_TICKET_KEY);
  return storedTicket ? JSON.parse(storedTicket) : null;
}

function renderTicket(ticket) {
  const statusLabels = {
    WAITING: 'Waiting',
    CALLED: 'Called',
    COMPLETED: 'Completed',
  };
  const statusLabel = statusLabels[ticket.status];
  if (!statusLabel || !Number.isInteger(Number(ticket.queueNumber))) {
    throw new Error('The queue service returned an invalid ticket');
  }

  const statusClass = ticket.status.toLowerCase();
  document.getElementById('serviceName').textContent = ticket.serviceName;
  document.getElementById('ticketNumber').textContent = formatQueueNumber(ticket.queueNumber);
  document.getElementById('ticketStatus').textContent = statusLabel;
  document.getElementById('ticketStatus').className = `ticket-status status-${statusClass}`;
  document.getElementById('queueDate').textContent = formatQueueDate(ticket.queueDate);
  document.getElementById('nowCalling').textContent = ticket.nowCalling
    ? formatQueueNumber(ticket.nowCalling)
    : 'No number called';
  document.getElementById('statusSummary').textContent = statusLabel;

  if (ticket.status === 'CALLED') {
    document.getElementById('estimatedWait').textContent = 'Please proceed';
    setMessage('Your number has been called. Please proceed to the consultation area.');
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
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('demo') === '1') {
      const isFlowDemo = searchParams.get('flow') === '1';
      const queueCheckInNav = document.getElementById('queueCheckInNav');
      const demoCheckInUrl = './queue-check-in.html?demo=1';
      queueCheckInNav.href = demoCheckInUrl;
      startDemoCheckIn.href = demoCheckInUrl;
      demoFlowActions.hidden = !isFlowDemo;

      const requestedStatus = searchParams.get('status');
      let flowTicket = null;
      if (isFlowDemo) {
        flowTicket = readDemoTicket();
        if (flowTicket && requestedStatus) {
          flowTicket.status = requestedStatus.toUpperCase();
          if (flowTicket.status === 'CALLED') {
            flowTicket.nowCalling = flowTicket.queueNumber;
            flowTicket.ticketsAhead = 0;
            flowTicket.estimatedWaitMinutes = null;
          } else if (flowTicket.status === 'COMPLETED') {
            flowTicket.nowCalling = null;
            flowTicket.ticketsAhead = 0;
            flowTicket.estimatedWaitMinutes = null;
          } else if (flowTicket.status === 'WAITING') {
            flowTicket.nowCalling = 12;
            flowTicket.ticketsAhead = 3;
            flowTicket.estimatedWaitMinutes = 45;
          }
          window.sessionStorage.setItem(DEMO_TICKET_KEY, JSON.stringify(flowTicket));
        }
      }

      if (isFlowDemo && !flowTicket) {
        demoNotice.hidden = false;
        demoNotice.querySelector('span').textContent =
          'Demo only; simulated check-in and tickets stay in this browser session.';
        demoNotice.querySelector('[aria-label="Demo ticket status"]').hidden = true;
        renderNoTicket();
        setMessage(
          'There is no demo ticket yet. Start at Queue Ticket & Check-in and simulate staff check-in to follow the flow.',
          'empty',
        );
        lastUpdated.textContent = 'Demo flow · no database records changed';
        return;
      }

      const status = flowTicket ? flowTicket.status : requestedStatus || 'WAITING';
      const demoStatus = ['WAITING', 'CALLED', 'COMPLETED'].find(
        (candidate) => candidate === status.toUpperCase(),
      );
      if (!demoStatus) {
        throw new Error('Unsupported demo status. Choose WAITING, CALLED, or COMPLETED.');
      }

      demoNotice.hidden = false;
      demoNotice.querySelector('span').textContent = isFlowDemo
        ? 'Simulated ticket only; changes stay in this browser session and never reach the database.'
        : 'Sample ticket only; this does not create or change a database record.';
      demoNotice.querySelector('[aria-label="Demo ticket status"]').hidden = false;
      demoNotice.querySelectorAll('[data-demo-status]').forEach((link) => {
        const linkStatus = link.dataset.demoStatus;
        link.href = isFlowDemo
          ? `?demo=1&flow=1&status=${linkStatus}`
          : `?demo=1&status=${linkStatus}`;
        if (linkStatus === demoStatus) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      });

      renderTicket({
        ...(flowTicket || {
          serviceName: 'General Consultation',
          queueDate: getClinicDate(),
          queueNumber: 15,
          nowCalling: demoStatus === 'WAITING' ? 12 : demoStatus === 'CALLED' ? 15 : null,
          ticketsAhead: demoStatus === 'WAITING' ? 3 : 0,
          estimatedWaitMinutes: demoStatus === 'WAITING' ? 45 : null,
        }),
        status: demoStatus,
      });
      lastUpdated.textContent = isFlowDemo
        ? 'Demo flow · no database records changed'
        : 'Sample data · not connected to the database';
      return;
    }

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
