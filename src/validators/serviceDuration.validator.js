'use strict';

const { isPositiveDatabaseInteger } = require('./databaseInteger.validator');

function isServiceDuration(value) {
  return isPositiveDatabaseInteger(value) && value <= 60 && value % 15 === 0;
}

module.exports = { isServiceDuration };
