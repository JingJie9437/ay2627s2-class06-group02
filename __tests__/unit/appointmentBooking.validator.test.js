'use strict';

beforeAll(() => jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2099-12-14T04:00:00Z')));
afterAll(() => jest.restoreAllMocks());

const { validateAppointmentBooking } = require('../../src/validators/appointmentBooking.validator');

const validBooking = () => ({
  serviceId: 1,
  doctorId: 1,
  appointmentDate: '2099-12-15',
  appointmentTime: '10:30',
});

describe('Appointment Booking Validator', () => {
  test('accepts a valid future appointment', () => {
    expect(validateAppointmentBooking(validBooking())).toEqual({
      valid: true,
      errors: {},
    });
  });

  test('rejects missing input', () => {
    expect(validateAppointmentBooking(null).valid).toBe(false);
  });

  test('rejects array input', () => {
    expect(validateAppointmentBooking([]).valid).toBe(false);
  });

  test('rejects an empty booking', () => {
    expect(validateAppointmentBooking({}).valid).toBe(false);
  });

  test('rejects unexpected fields', () => {
    const result = validateAppointmentBooking({
      ...validBooking(),
      status: 'COMPLETED',
    });

    expect(result.valid).toBe(false);
    expect(result.errors.status).toBeDefined();
  });

  test('rejects invalid service IDs', () => {
    const result = validateAppointmentBooking({
      ...validBooking(),
      serviceId: -1,
    });

    expect(result.errors.serviceId).toBeDefined();
  });

  test('rejects invalid doctor IDs', () => {
    const result = validateAppointmentBooking({
      ...validBooking(),
      doctorId: '1',
    });

    expect(result.errors.doctorId).toBeDefined();
  });

  test('rejects impossible calendar dates', () => {
    const result = validateAppointmentBooking({
      ...validBooking(),
      appointmentDate: '2099-02-30',
    });

    expect(result.errors.appointmentDate).toBeDefined();
  });

  test('rejects invalid time formats', () => {
    const result = validateAppointmentBooking({
      ...validBooking(),
      appointmentTime: '25:90',
    });

    expect(result.errors.appointmentTime).toBeDefined();
  });

  test('rejects past appointments', () => {
    const result = validateAppointmentBooking({
      ...validBooking(),
      appointmentDate: '2020-01-01',
    });

    expect(result.errors.appointmentDate).toBeDefined();
  });

  test('rejects missing appointment time', () => {
    const booking = validBooking();
    delete booking.appointmentTime;

    expect(validateAppointmentBooking(booking).errors.appointmentTime).toBeDefined();
  });

  test('rejects missing appointment date', () => {
    const booking = validBooking();
    delete booking.appointmentDate;

    expect(validateAppointmentBooking(booking).errors.appointmentDate).toBeDefined();
  });
});
