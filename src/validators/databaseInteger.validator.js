const MAX_DATABASE_INTEGER = 2_147_483_647;

function isPositiveDatabaseInteger(value) {
  return Number.isInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER;
}

function parseDatabaseId(value) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;

  const id = Number(value);
  return isPositiveDatabaseInteger(id) ? id : null;
}

module.exports = { isPositiveDatabaseInteger, parseDatabaseId };
