
const express = require('express');

const {
  getAllSchedules,
  getSchedulesByDoctor,
  createSchedule,
  updateSchedule,
  deleteSchedule
} = require('../models/DoctorSchedule.model');

const router = express.Router();

// Requires verified authentication middleware
// to populate req.user before this router.
function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: 'Please log in first.'
    });
  }

  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({
      error: 'Admin access only.'
    });
  }

  next();
}

// GET /api/admin/doctor-schedules
// GET /api/admin/doctor-schedules?doctorId=1
router.get('/', requireAdmin, async (req, res, next) => {
  try {
    const { doctorId } = req.query;

    if (doctorId !== undefined) {
      const id = Number(doctorId);

      if (!Number.isSafeInteger(id) || id <= 0) {
        return res.status(400).json({
          error: 'Invalid doctor ID.'
        });
      }

      const schedules = await getSchedulesByDoctor(id);
      return res.status(200).json(schedules);
    }

    const schedules = await getAllSchedules();
    return res.status(200).json(schedules);

  } catch (error) {
    next(error);
  }
});

// POST /api/admin/doctor-schedules
// Create a new doctor working schedule
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const {
      doctor_id,
      date,
      start_time,
      end_time
    } = req.body || {};

    // Validate doctor ID
    if (!Number.isSafeInteger(doctor_id) || doctor_id <= 0) {
      return res.status(400).json({
        error: 'Invalid doctor ID.'
      });
    }

    // Validate date format and actual calendar date
    const validDate =
      typeof date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(`${date}T00:00:00Z`)) &&
      new Date(`${date}T00:00:00Z`)
        .toISOString()
        .slice(0, 10) === date;

    if (!validDate) {
      return res.status(400).json({
        error: 'Enter a valid date in YYYY-MM-DD format.'
      });
    }

    // Validate time format (HH:MM)
    const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

    if (
      typeof start_time !== 'string' ||
      typeof end_time !== 'string' ||
      !timePattern.test(start_time) ||
      !timePattern.test(end_time)
    ) {
      return res.status(400).json({
        error: 'Time must be in HH:MM format.'
      });
    }

    // Start time must be earlier than end time
    if (start_time >= end_time) {
      return res.status(400).json({
        error: 'Start time must be earlier than end time.'
      });
    }

    // Create the schedule in PostgreSQL
    const schedule = await createSchedule(
      doctor_id,
      date,
      start_time,
      end_time
    );

    return res.status(201).json(schedule);

  } catch (error) {
    next(error);
  }
});

// PUT /api/admin/doctor-schedules/:id
// Update an existing doctor working schedule
router.put('/:id', requireAdmin, async (req, res, next) => {
  try {
    const scheduleId = Number(req.params.id);

    // Validate schedule ID
    if (
      !Number.isSafeInteger(scheduleId) ||
      scheduleId <= 0
    ) {
      return res.status(400).json({
        error: 'Invalid schedule ID.'
      });
    }

    const {
      date,
      start_time,
      end_time
    } = req.body || {};

    // Validate the date
    const validDate =
      typeof date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(`${date}T00:00:00Z`)) &&
      new Date(`${date}T00:00:00Z`)
        .toISOString()
        .slice(0, 10) === date;

    if (!validDate) {
      return res.status(400).json({
        error: 'Enter a valid date in YYYY-MM-DD format.'
      });
    }

    // Validate working hours
    const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

    if (
      typeof start_time !== 'string' ||
      typeof end_time !== 'string' ||
      !timePattern.test(start_time) ||
      !timePattern.test(end_time)
    ) {
      return res.status(400).json({
        error: 'Time must be in HH:MM format.'
      });
    }

    if (start_time >= end_time) {
      return res.status(400).json({
        error: 'Start time must be earlier than end time.'
      });
    }

    // Update the schedule in PostgreSQL
    const updatedSchedule = await updateSchedule(
      scheduleId,
      date,
      start_time,
      end_time
    );

    return res.status(200).json(updatedSchedule);

  } catch (error) {
    next(error);
  }
});


 // DELETE /api/admin/doctor-schedules/:id
// Remove a doctor's working schedule.
router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const scheduleId = Number(req.params.id);

    // Validate the schedule ID.
    if (
      !Number.isSafeInteger(scheduleId) ||
      scheduleId <= 0
    ) {
      return res.status(400).json({
        error: 'Invalid schedule ID.'
      });
    }

    // The model checks for existing appointments
    // before allowing deletion.
    const deletedSchedule = await deleteSchedule(scheduleId);

    return res.status(200).json({
      message: 'Doctor schedule deleted successfully.',
      schedule: deletedSchedule
    });

  } catch (error) {
    next(error);
  }
});

module.exports = router;
