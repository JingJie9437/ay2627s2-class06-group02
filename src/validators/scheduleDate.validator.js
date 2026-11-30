const { getBookingWindow } = require('./appointmentWindow');

function assertScheduleDate(date, now = Date.now()) {
  const validDate =
    typeof date === 'string' &&
    /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(`${date}T00:00:00Z`)) &&
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;

  let message;
  if (!validDate) message = 'Enter a valid date in YYYY-MM-DD format.';
  else if (date < getBookingWindow(now).minDate)
    message = 'Working date must be today or later (Singapore time).';

  if (message) {
    const error = new Error(message);
    error.status = 400;
    throw error;
  }
}

module.exports = { assertScheduleDate };
