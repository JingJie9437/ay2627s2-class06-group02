const express = require('express');
const createError = require('http-errors');
const path = require('path');

// Import route handlers
const somethingRouter = require('./routers/Something.router');
const personRouter = require('./routers/Person.router');
const profileRouter = require('./routers/profileRouter');
const appointmentRouter = require('./routers/appointmentRouter');
const adminServiceRouter = require('./routers/AdminService.router');
const adminDoctorRouter = require('./routers/AdminDoctor.router');
const serviceRouter = require('./routers/Service.router');
const doctorRouter = require('./routers/Doctor.router');
const scheduleRouter = require('./routers/AdminDoctorSchedule.router');
const { requireAuth, requireRole } = require('./middlewares/auth.middleware');
const queueRouter = require('./routers/Queue.router');
const adminOperationsRouter = require('./routers/adminOperationsRouter');
const authRouter = require('./routers/Auth.router');
const notificationRouter = require('./routers/Notification.router');
const app = express();

// Parse incoming JSON request bodies (e.g. from POST/PUT requests)
app.use(express.json());

// Serve static files (HTML, CSS, JS, images) from the 'public' folder.
// e.g. src/public/index.html is accessible at http://localhost:<port>/
app.use(express.static(path.join(__dirname, 'public')));

// Browsers automatically request /favicon.ico â€” return 204 (no content) to avoid 404 noise.
app.get('/favicon.ico', (req, res) => res.status(204).end());

app.use('/somethings', somethingRouter);
app.use('/persons', personRouter);
app.use('/api/auth', authRouter);
app.use('/api/admin/doctor-schedules', requireAuth, requireRole('ADMIN'), scheduleRouter);
app.use('/api/admin/services', requireAuth, requireRole('ADMIN'), adminServiceRouter);
app.use('/api/admin/doctors', requireAuth, requireRole('ADMIN'), adminDoctorRouter);
app.use('/api/services', serviceRouter);
app.use('/api/doctors', doctorRouter);
app.use('/api/users', profileRouter);
app.use('/api/appointments', appointmentRouter);
app.use('/api/queue', requireAuth, queueRouter);
app.use('/api/admin', adminOperationsRouter);
app.use('/api/notifications', notificationRouter);

// 404 handler â€” if no route above matched the request,
// create a 404 error and pass it to the error handler below.
app.use((req, res, next) => {
  next(createError(404, `Unknown resource ${req.method} ${req.originalUrl}`));
});

// Global error handler â€” catches all errors thrown or passed via next(err).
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
