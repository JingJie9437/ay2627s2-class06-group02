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

  return null;
}

module.exports = { validateWorkingPeriod };
