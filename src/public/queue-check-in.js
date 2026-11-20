const DEMO_TICKET_KEY = 'qnext-member3-demo-ticket';

const demoParams = new URLSearchParams(window.location.search);
const demoCheckInCard = document.getElementById('demoCheckInCard');
const simulateCheckInButton = document.getElementById('simulateCheckIn');
const trackDemoTicketLink = document.getElementById('trackDemoTicket');
const resetDemoButton = document.getElementById('resetDemo');
const demoCheckInFeedback = document.getElementById('demoCheckInFeedback');

function readDemoTicket() {
  const storedTicket = window.sessionStorage.getItem(DEMO_TICKET_KEY);
  return storedTicket ? JSON.parse(storedTicket) : null;
}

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

function refreshDemoControls() {
  const ticket = readDemoTicket();
  simulateCheckInButton.hidden = Boolean(ticket);
  trackDemoTicketLink.hidden = !ticket;
  resetDemoButton.hidden = !ticket;
  demoCheckInFeedback.textContent = ticket
    ? `Demo ticket Q-${String(ticket.queueNumber).padStart(3, '0')} is ready to track.`
    : 'No demo ticket yet. Simulate staff check-in to issue the sample ticket.';
}

if (demoParams.get('demo') === '1') {
  demoCheckInCard.hidden = false;
  document.getElementById('notice-title').textContent = 'Demo check-in is simulated';
  document.getElementById('noticeText').textContent =
    'In the real flow, clinic staff check in your appointment and issue your queue ticket. Use the sample below to preview that flow without changing real records.';

  const demoQueueUrl = './my-queue.html?demo=1&flow=1';
  document.getElementById('myQueueNav').href = demoQueueUrl;
  document.getElementById('viewMyQueue').href = demoQueueUrl;
  trackDemoTicketLink.href = demoQueueUrl;

  if (demoParams.get('reset') === '1') {
    window.sessionStorage.removeItem(DEMO_TICKET_KEY);
  }

  simulateCheckInButton.addEventListener('click', () => {
    const ticket = {
      serviceName: 'General Consultation',
      queueDate: getClinicDate(),
      queueNumber: 15,
      status: 'WAITING',
      nowCalling: 12,
      ticketsAhead: 3,
      estimatedWaitMinutes: 45,
    };
    window.sessionStorage.setItem(DEMO_TICKET_KEY, JSON.stringify(ticket));
    window.location.assign(demoQueueUrl);
  });

  resetDemoButton.addEventListener('click', () => {
    window.sessionStorage.removeItem(DEMO_TICKET_KEY);
    refreshDemoControls();
  });

  try {
    refreshDemoControls();
  } catch (error) {
    simulateCheckInButton.disabled = true;
    demoCheckInFeedback.textContent = `Demo storage is unavailable: ${error.message}`;
  }
}
