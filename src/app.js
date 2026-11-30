'use strict';

const express = require('express');
const createError = require('http-errors');
const path = require('path');

const authRouter = require('./routers/Auth.router');

const { requireAuth, requireRole, requirePageRole } = require('./middlewares/auth.middleware');

const adminDoctorScheduleRouter = require('./routers/AdminDoctorSchedule.router');
const adminServiceRouter = require('./routers/AdminService.router');
const adminDoctorRouter = require('./routers/AdminDoctor.router');

const somethingRouter = require('./routers/Something.router');
const serviceRouter = require('./routers/Service.router');
const personRouter = require('./routers/Person.router');
const doctorRouter = require('./routers/Doctor.router');

const patientProfileRouter = require('./routers/PatientProfile.router');
const appointmentBookingRouter = require('./routers/AppointmentBooking.router');
const queueRouter = require('./routers/Queue.router');
const adminOperationsRouter = require('./routers/adminOperationsRouter');
const notificationRouter = require('./routers/Notification.router');

const app = express();

app.use(express.json());

// Admin documents stay outside public/ so static URLs cannot bypass authentication.
app.get(
  [
    '/admin-services.html',
    '/admin-doctors.html',
    '/admin-schedules.html',
    '/admin-dashboard.html',
    '/admin-queue.html',
  ],
  ...requirePageRole('ADMIN'),
  (req, res) => {
    res.sendFile(path.join(__dirname, 'views', 'admin', path.basename(req.path).toLowerCase()));
  },
);
app.use(express.static(path.join(__dirname, 'public')));

app.get('/favicon.ico', (req, res) => res.status(204).end());

// Authentication
app.use('/api/auth', authRouter);

// Admin routes
app.use(
  '/api/admin/doctor-schedules',
  requireAuth,
  requireRole('ADMIN'),
  adminDoctorScheduleRouter,
);

app.use('/api/admin/services', requireAuth, requireRole('ADMIN'), adminServiceRouter);

app.use('/api/admin/doctors', requireAuth, requireRole('ADMIN'), adminDoctorRouter);
app.use('/api/admin', requireAuth, requireRole('ADMIN'), adminOperationsRouter);

app.use('/api/catalog-photos', require('./routers/CatalogPhoto.router'));

// Existing routes
app.use('/somethings', somethingRouter);
app.use('/api/services', serviceRouter);
app.use('/persons', personRouter);
app.use('/api/doctors', doctorRouter);

// Member 2 patient routes
app.use('/api/patients', patientProfileRouter);
app.use('/api/appointments', appointmentBookingRouter);
app.use('/api/queue', requireAuth, queueRouter);
app.use('/api/notifications', notificationRouter);

// Handle unknown routes
app.use((req, res, next) =>
  next(createError(404, `Unknown resource ${req.method} ${req.originalUrl}`)),
);

// Error handler
app.use((error, req, res, _next) => {
  void _next;
  console.error(error);

  const status = error.status || 500;

  return res.status(status).json({
    error: error.message,
  });
});

module.exports = app;
