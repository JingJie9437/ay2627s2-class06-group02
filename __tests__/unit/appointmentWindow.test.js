const { getBookingWindow } = require('../../src/validators/appointmentWindow');
const { validateAppointmentBooking } = require('../../src/validators/appointmentBooking.validator');

afterEach(() => jest.restoreAllMocks());

test('the booking window follows Singapore midnight across a month and year boundary', () => {
  expect(getBookingWindow(Date.parse('2026-12-31T15:59:59Z'))).toEqual({
    minDate: '2026-12-31',
    maxDate: '2027-01-03',
  });
  expect(getBookingWindow(Date.parse('2026-12-31T16:00:00Z'))).toEqual({
    minDate: '2027-01-01',
    maxDate: '2027-01-04',
  });
});

test('allows the inclusive four-day window and rejects later dates', () => {
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-24T04:00:00Z'));
  const booking = {
    serviceId: 1,
    doctorId: 1,
    appointmentDate: '2026-11-24',
    appointmentTime: '13:15',
  };
  expect(validateAppointmentBooking(booking).valid).toBe(true);
  expect(validateAppointmentBooking({ ...booking, appointmentDate: '2026-11-25' }).valid).toBe(
    true,
  );
  expect(
    validateAppointmentBooking({ ...booking, appointmentDate: '2026-11-28' }).errors
      .appointmentDate,
  ).toBeDefined();
});

test.each(['10:01', '10:14', '10:41', '10:59'])('rejects non-quarter-hour starts: %s', (time) => {
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-24T04:00:00Z'));
  expect(
    validateAppointmentBooking({
      serviceId: 1,
      doctorId: 1,
      appointmentDate: '2026-11-25',
      appointmentTime: time,
    }).errors.appointmentTime,
  ).toBeDefined();
});
