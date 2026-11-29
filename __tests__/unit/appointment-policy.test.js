const { validateAppointmentBooking } = require('../../src/validators/appointmentBooking.validator');
const { getBookingWindow } = require('../../src/validators/appointmentWindow');
const { validateWorkingPeriod } = require('../../src/validators/workingPeriod.validator');
afterEach(() => jest.restoreAllMocks());
test('14:28 skips 14:30 and accepts 14:45; exactly 15 minutes is inclusive', () => {
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-30T14:28:00+08:00'));
  const booking = {
    serviceId: 1,
    doctorId: 1,
    appointmentDate: '2026-11-30',
    appointmentTime: '14:30',
  };
  expect(validateAppointmentBooking(booking).valid).toBe(false);
  expect(validateAppointmentBooking({ ...booking, appointmentTime: '14:45' }).valid).toBe(true);
  clock.mockReturnValue(Date.parse('2026-11-30T14:30:00+08:00'));
  expect(validateAppointmentBooking({ ...booking, appointmentTime: '14:45' }).valid).toBe(true);
  clock.mockReturnValue(Date.parse('2026-11-30T14:30:00.001+08:00'));
  expect(validateAppointmentBooking({ ...booking, appointmentTime: '14:45' }).valid).toBe(false);
});
test('four calendar days cross the month boundary and reject the fifth day', () => {
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-30T08:00:00+08:00'));
  expect(getBookingWindow()).toEqual({ minDate: '2026-11-30', maxDate: '2026-12-03' });
  for (const appointmentDate of ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']) {
    expect(
      validateAppointmentBooking({
        serviceId: 1,
        doctorId: 1,
        appointmentDate,
        appointmentTime: '14:00',
      }).valid,
    ).toBe(true);
  }
  expect(
    validateAppointmentBooking({
      serviceId: 1,
      doctorId: 1,
      appointmentDate: '2026-12-04',
      appointmentTime: '14:00',
    }).valid,
  ).toBe(false);
});
test.each([
  ['08:00', '20:00', null],
  ['07:59', '20:00', 'clinic hours'],
  ['08:00', '20:01', 'clinic hours'],
])('schedule hours %s–%s respect clinic boundaries', (start, end, error) => {
  const result = validateWorkingPeriod('2099-01-01', start, end);
  if (error) expect(result).toContain(error);
  else expect(result).toBeNull();
});
