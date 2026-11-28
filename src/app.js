const express = require('express');
const createError = require('http-errors');
const path = require('path');
const authRouter = require('./routers/Auth.router');

// Import route handlers
const { requireAuth, requireRole, requirePageRole } = require('./middlewares/auth.middleware');
const patientProfileRouter = require('./routers/PatientProfile.router');
const appointmentBookingRouter = require('./routers/AppointmentBooking.router');
const adminDoctorScheduleRouter = require('./routers/AdminDoctorSchedule.router');
const adminServiceRouter = require('./routers/AdminService.router');
const adminDoctorRouter = require('./routers/AdminDoctor.router');
const somethingRouter = require('./routers/Something.router');
const serviceRouter = require('./routers/Service.router');
const personRouter = require('./routers/Person.router');
const doctorRouter = require('./routers/Doctor.router');

const app = express();

// Parse incoming JSON request bodies (e.g. from POST/PUT requests)
app.use(express.json());

// Serve static files (HTML, CSS, JS, images) from the 'public' folder.
// e.g. src/public/index.html is accessible at http://localhost:<port>/
app.get(
  ['/admin-services.html', '/admin-doctors.html', '/admin-schedules.html'],
  ...requirePageRole('ADMIN'),
  (req, res) => {
    res.sendFile(path.join(__dirname, 'views', 'admin', path.basename(req.path).toLowerCase()));
  },
);
app.use(express.static(path.join(__dirname, 'public')));

// Browsers automatically request /favicon.ico — return 204 (no content) to avoid 404 noise.
app.get('/favicon.ico', (req, res) => res.status(204).end());

// verify user's JWT and allow admin only
app.use('/api/auth', authRouter);
app.use(
  '/api/admin/doctor-schedules',
  requireAuth,
  requireRole('ADMIN'),
  adminDoctorScheduleRouter,
);

app.use('/api/admin/services', requireAuth, requireRole('ADMIN'), adminServiceRouter);

app.use('/api/admin/doctors', requireAuth, requireRole('ADMIN'), adminDoctorRouter);
app.use('/somethings', somethingRouter);
app.use('/api/services', serviceRouter);
app.use('/persons', personRouter);
app.use('/api/doctors', doctorRouter);
app.use('/api/patients', patientProfileRouter);
app.use('/api/appointments', appointmentBookingRouter);

// 404 handler — if no route above matched the request,
// create a 404 error and pass it to the error handler below.
app.use((req, res, next) => {
  next(createError(404, `Unknown resource ${req.method} ${req.originalUrl}`));
});

// Global error handler — catches all errors thrown or passed via next(err).
// Sends a consistent JSON response instead of Express's default HTML error page.
// NOTE: Express requires exactly 4 parameters (error, req, res, next) to recognize
// this as an error handler. 'next' is not used here, so we disable the ESLint rule.
// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
  console.error(error);
  const status = error.status || 500;
  res.status(status).json({ error: error.message });
});

module.exports = app;
