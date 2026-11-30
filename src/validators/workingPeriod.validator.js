const { assertScheduleDate } = require('./scheduleDate.validator');
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

function validateWorkingPeriod(date, startTime, endTime) {
  try {
    assertScheduleDate(date);
  } catch (error) {
    return error.message;
  }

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
    return 'Doctor schedules must stay within clinic hours, 08:00 to 20:00.';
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

module.exports = { validateWorkingPeriod, assertWorkingPeriod };
