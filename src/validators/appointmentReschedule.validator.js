'use strict';

const { validateAppointmentBooking } = require('./appointmentBooking.validator');

function validateAppointmentReschedule(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      valid: false,
      errors: {
        appointment: 'A valid appointment object is required.',
      },
    };
  }

  const errors = {};

  const allowedFields = ['appointmentDate', 'appointmentTime'];

  for (const field of Object.keys(input)) {
    if (!allowedFields.includes(field)) {
      errors[field] = 'This field is not allowed.';
    }
  }

  const bookingValidation = validateAppointmentBooking({
    serviceId: 1,
    doctorId: 1,
    appointmentDate: input.appointmentDate,
    appointmentTime: input.appointmentTime,
  });

  if (bookingValidation.errors.appointmentDate) {
    errors.appointmentDate = bookingValidation.errors.appointmentDate;
  }

  if (bookingValidation.errors.appointmentTime) {
    errors.appointmentTime = bookingValidation.errors.appointmentTime;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

module.exports = {
  validateAppointmentReschedule,
};
