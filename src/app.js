'use strict';

const express = require('express');
const createError = require('http-errors');
const path = require('path');

const somethingRouter = require('./routers/Something.router');
const personRouter = require('./routers/Person.router');
const patientProfileRouter = require('./routers/PatientProfile.router');
const appointmentBookingRouter = require('./routers/AppointmentBooking.router');

const app = express();

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/favicon.ico', (req, res) => res.status(204).end());

app.use('/somethings', somethingRouter);
app.use('/persons', personRouter);
app.use('/api/patients', patientProfileRouter);
app.use('/api/appointments', appointmentBookingRouter);

app.use((req, res, next) =>
  next(createError(404, `Unknown resource ${req.method} ${req.originalUrl}`)),
);

app.use((error, req, res, _next) => {
  void _next;
  console.error(error);

  const status = error.status || 500;

  return res.status(status).json({
    error: error.message,
  });
});

module.exports = app;
