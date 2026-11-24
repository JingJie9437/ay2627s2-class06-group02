'use strict';

// IDs and minute counts use PostgreSQL INTEGER columns throughout Members 1/2.
function isPositiveDatabaseInteger(value) {
  return Number.isInteger(value) && value > 0 && value <= 2147483647;
}

module.exports = { isPositiveDatabaseInteger };
