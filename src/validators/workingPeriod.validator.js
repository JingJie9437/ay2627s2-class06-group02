const clinicDateFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore' });
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const pastDateMessage = 'Working date must be today or later (Singapore time).';

function isPastWorkingDate(date) {
  return date < clinicDateFormatter.format(new Date());
}

function assertCurrentWorkingDate(date) {
  if (isPastWorkingDate(date)) {
    const error = new Error(pastDateMessage);
    error.status = 400;
    throw error;
  }
}

function validateWorkingPeriod(date, startTime, endTime) {
  if (typeof date !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(date)) {
    return 'Enter a valid date in YYYY-MM-DD format.';
  }

  const midnight = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date) {
    return 'Enter a valid date in YYYY-MM-DD format.';
  }

  if (isPastWorkingDate(date)) return pastDateMessage;

  if (
    typeof startTime !== 'string' ||
    typeof endTime !== 'string' ||
    !timePattern.test(startTime) ||
    !timePattern.test(endTime)
  ) {
    return 'Time must be in HH:MM format.';
  }

  if (startTime >= endTime) {
    return 'Start time must be earlier than end time.';
  }

  if (startTime < '08:00' || endTime > '20:00') {
    return 'Doctor schedules must stay within clinic hours, 08:00 to 20:00 (Singapore time).';
  }

  return null;
}

function assertWorkingPeriod(date, startTime, endTime) {
  const message = validateWorkingPeriod(date, startTime, endTime);
  if (message) {
    const error = new Error(message);
    error.status = 400;
    throw error;
  }
}

module.exports = { validateWorkingPeriod, assertCurrentWorkingDate, assertWorkingPeriod };
