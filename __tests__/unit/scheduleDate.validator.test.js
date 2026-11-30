const { assertScheduleDate } = require('../../src/validators/scheduleDate.validator');

test('schedule dates change at Singapore midnight, independent of the server timezone', () => {
  const beforeMidnight = Date.parse('2026-11-26T15:59:59.999Z');
  const midnight = Date.parse('2026-11-26T16:00:00.000Z');
  expect(() => assertScheduleDate('2026-11-26', beforeMidnight)).not.toThrow();
  expect(() => assertScheduleDate('2026-11-26', midnight)).toThrow('today or later');
  expect(() => assertScheduleDate('2026-11-27', midnight)).not.toThrow();
  expect(() => assertScheduleDate('2027-01-01', midnight)).not.toThrow();
});

test.each([undefined, null, '', '2026-02-30', '2026-13-01', '26/11/2026', '2026-11-26T00:00:00Z'])(
  'invalid calendar date %p is rejected as a client error',
  (date) => {
    expect(() => assertScheduleDate(date)).toThrow(
      expect.objectContaining({ status: 400, message: 'Enter a valid date in YYYY-MM-DD format.' }),
    );
  },
);
