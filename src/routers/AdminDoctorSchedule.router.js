
const express = require('express');
const { validateWorkingPeriod } = require('../validators/workingPeriod.validator');
const {
  isPositiveDatabaseInteger,
  parseDatabaseId
} = require('../validators/databaseInteger.validator');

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
      const id = parseDatabaseId(doctorId);

      if (id === null) {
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
    if (!isPositiveDatabaseInteger(doctor_id)) {
      return res.status(400).json({
        error: 'Invalid doctor ID.'
      });
    }

    const validationError = validateWorkingPeriod(date, start_time, end_time);
    if (validationError) {
      return res.status(400).json({ error: validationError });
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
    const scheduleId = parseDatabaseId(req.params.id);

    // Validate schedule ID
    if (scheduleId === null) {
      return res.status(400).json({
        error: 'Invalid schedule ID.'
      });
    }

    const {
      date,
      start_time,
      end_time
    } = req.body || {};

    const validationError = validateWorkingPeriod(date, start_time, end_time);
    if (validationError) {
      return res.status(400).json({ error: validationError });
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
    const scheduleId = parseDatabaseId(req.params.id);

    // Validate the schedule ID.
    if (scheduleId === null) {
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
