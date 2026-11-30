const express = require('express');
const operations = require('../models/adminOperationsModel');
const router = express.Router();

function positiveId(value) {
  return (
    typeof value === 'string' &&
    /^[1-9]\d*$/.test(value) &&
    Number.isSafeInteger(Number(value)) &&
    Number(value) <= 2147483647
  );
}
function validDate(value) {
  if (value === undefined) return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000'))
    return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
const run = (action) => async (req, res, next) => {
  try {
    return await action(req, res);
  } catch (error) {
    return next(error);
  }
};
router.get(
  '/dashboard/summary',
  run(async (req, res) => {
    if (Object.keys(req.query).some((key) => key !== 'date') || !validDate(req.query.date))
      return res.status(400).json({ error: 'Enter a valid date (YYYY-MM-DD).' });
    return res.json({ summary: await operations.getDashboardSummary(req.query.date) });
  }),
);
router.get(
  '/appointments',
  run(async (req, res) => {
    if (
      Object.keys(req.query).some(
        (key) => !['date', 'search', 'doctorId', 'serviceId', 'status'].includes(key),
      ) ||
      !validDate(req.query.date) ||
      ['doctorId', 'serviceId'].some(
        (key) => req.query[key] !== undefined && !positiveId(req.query[key]),
      ) ||
      (req.query.search !== undefined &&
        (typeof req.query.search !== 'string' || req.query.search.length > 100)) ||
      (req.query.status !== undefined &&
        !['BOOKED', 'CHECKED_IN', 'CANCELLED', 'COMPLETED'].includes(req.query.status))
    ) {
      return res.status(400).json({ error: 'Enter valid appointment filters.' });
    }
    return res.json({ appointments: await operations.listAppointments(req.query) });
  }),
);
router.post(
  '/appointments/:id/check-in',
  run(async (req, res) => {
    if (!positiveId(req.params.id))
      return res.status(400).json({ error: 'Enter a valid appointment ID.' });
    const ticket = await operations.checkInAppointment(Number(req.params.id));
    return res.status(200).json({ ticket });
  }),
);
router.get(
  '/queue/rooms',
  run(async (req, res) => res.json({ rooms: await operations.listRooms() })),
);
router.get(
  '/queue',
  run(async (req, res) => {
    if (!positiveId(req.query.serviceId))
      return res.status(400).json({ error: 'Choose a service.' });
    return res.json({ tickets: await operations.listQueue(Number(req.query.serviceId)) });
  }),
);
router.post(
  '/queue/call-next',
  run(async (req, res) => {
    const { serviceId, ticketId, roomNumber } = req.body || {};
    if (![serviceId, ticketId].every((id) => Number.isInteger(id) && id > 0 && id <= 2147483647)) {
      return res.status(400).json({ error: 'Choose a valid service and waiting ticket.' });
    }
    if (![1, 2, 3].includes(roomNumber))
      return res.status(400).json({ error: 'Choose Room 1, 2 or 3 before calling the patient.' });
    return res.json({ ticket: await operations.callNext(serviceId, ticketId, roomNumber) });
  }),
);
router.post(
  '/queue/:ticketId/complete',
  run(async (req, res) => {
    if (!positiveId(req.params.ticketId))
      return res.status(400).json({ error: 'Enter a valid ticket ID.' });
    return res.json({ ticket: await operations.completeTicket(Number(req.params.ticketId)) });
  }),
);
// eslint-disable-next-line no-unused-vars
router.use((error, req, res, next) =>
  res.status(error.status || 500).json({
    error:
      error.status && error.status < 500
        ? error.message
        : 'Clinic operations are unavailable. Please refresh and try again.',
  }),
);
module.exports = router;
