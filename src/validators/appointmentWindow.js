'use strict';

function getBookingWindow(now = Date.now()) {
  const clinicNow = new Date(now + 8 * 60 * 60 * 1000);
  const minDate = clinicNow.toISOString().slice(0, 10);
  clinicNow.setUTCDate(clinicNow.getUTCDate() + 1);
  return { minDate, maxDate: clinicNow.toISOString().slice(0, 10) };
}

module.exports = { getBookingWindow };
