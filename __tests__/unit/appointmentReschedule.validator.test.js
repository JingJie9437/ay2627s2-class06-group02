'use strict';

beforeAll(() => jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2099-12-14T04:00:00Z')));
afterAll(() => jest.restoreAllMocks());

const {
  validateAppointmentReschedule,
} = require('../../src/validators/appointmentReschedule.validator');

describe('Appointment Rescheduling Validator', () => {
  test('accepts a valid future appointment', () => {
    const result = validateAppointmentReschedule({
      appointmentDate: '2099-12-15',
      appointmentTime: '10:30',
    });

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual({});
  });

  test('rejects a past appointment', () => {
    const result = validateAppointmentReschedule({
      appointmentDate: '2020-01-01',
      appointmentTime: '10:30',
    });

    expect(result.valid).toBe(false);
    expect(result.errors.appointmentDate).toBeDefined();
  });

  test('rejects an invalid calendar date', () => {
    const result = validateAppointmentReschedule({
      appointmentDate: '2099-02-30',
      appointmentTime: '10:30',
    });

    expect(result.valid).toBe(false);
    expect(result.errors.appointmentDate).toBeDefined();
  });

  test('rejects an invalid time', () => {
    const result = validateAppointmentReschedule({
      appointmentDate: '2099-12-15',
      appointmentTime: '25:90',
    });

    expect(result.valid).toBe(false);
    expect(result.errors.appointmentTime).toBeDefined();
  });

  test('rejects missing appointment fields', () => {
    const result = validateAppointmentReschedule({});

    expect(result.valid).toBe(false);
    expect(result.errors.appointmentDate).toBeDefined();
    expect(result.errors.appointmentTime).toBeDefined();
  });

  test('rejects unexpected fields', () => {
    const result = validateAppointmentReschedule({
      appointmentDate: '2099-12-15',
      appointmentTime: '10:30',
      doctorId: 5,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.doctorId).toBeDefined();
  });

  test('rejects a null request body', () => {
    const result = validateAppointmentReschedule(null);

    expect(result.valid).toBe(false);
    expect(result.errors.appointment).toBeDefined();
  });

  test('rejects an array request body', () => {
    const result = validateAppointmentReschedule([]);

    expect(result.valid).toBe(false);
    expect(result.errors.appointment).toBeDefined();
  });
});
