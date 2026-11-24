'use strict';

const ALLOWED_FIELDS = ['serviceId', 'doctorId', 'appointmentDate', 'appointmentTime'];

function validateAppointmentBooking(input) {
  const errors = {};

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      valid: false,
      errors: {
        appointment: 'A valid appointment object is required.',
      },
    };
  }

  for (const field of Object.keys(input)) {
    if (!ALLOWED_FIELDS.includes(field)) {
      errors[field] = 'This field is not allowed.';
    }
  }

  for (const field of ['serviceId', 'doctorId']) {
    if (!Number.isSafeInteger(input[field]) || input[field] <= 0 || input[field] > 2147483647) {
      errors[field] = 'A positive integer is required.';
    }
  }

  if (
    typeof input.appointmentDate !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(input.appointmentDate)
  ) {
    errors.appointmentDate = 'Date must use YYYY-MM-DD format.';
  } else {
    const [year, month, day] = input.appointmentDate.split('-').map(Number);

    const date = new Date(Date.UTC(year, month - 1, day));

    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      errors.appointmentDate = 'Appointment date is invalid.';
    }
  }

  if (
    typeof input.appointmentTime !== 'string' ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.appointmentTime)
  ) {
    errors.appointmentTime = 'Time must use HH:mm in 24-hour format.';
  }

  if (!errors.appointmentDate && !errors.appointmentTime) {
    const appointmentDateTime = new Date(
      `${input.appointmentDate}T${input.appointmentTime}:00+08:00`,
    );

    if (appointmentDateTime.getTime() <= Date.now()) {
      errors.appointmentDate = 'Appointment must be in the future.';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

module.exports = {
  validateAppointmentBooking,
};
