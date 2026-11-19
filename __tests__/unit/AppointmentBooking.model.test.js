'use strict';

jest.mock('../../src/models/db', () => ({
  query: jest.fn(),
}));

const pool = require('../../src/models/db');
const { createAppointment } = require('../../src/models/AppointmentBooking.model');

const booking = {
  serviceId: 1,
  doctorId: 2,
  appointmentDate: '2099-12-15',
  appointmentTime: '10:30',
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Appointment Booking Model', () => {
  test('creates an appointment using parameterized SQL', async () => {
    const createdAppointment = {
      appointmentId: 10,
      userId: 7,
      ...booking,
      appointmentTime: '10:30:00',
      status: 'BOOKED',
    };

    pool.query.mockResolvedValue({
      rows: [createdAppointment],
    });

    const result = await createAppointment(7, booking);

    expect(result).toEqual(createdAppointment);

    expect(pool.query).toHaveBeenCalledTimes(1);

    const [sql, parameters] = pool.query.mock.calls[0];

    expect(sql).toContain('INSERT INTO appointments');
    expect(sql).toContain("role = 'PATIENT'");
    expect(sql).toContain("status = 'ACTIVE'");
    expect(sql).toContain('RETURNING');

    expect(parameters).toEqual([7, 1, 2, '2099-12-15', '10:30']);
  });

  test('returns null when no active patient is found', async () => {
    pool.query.mockResolvedValue({
      rows: [],
    });

    const result = await createAppointment(999, booking);

    expect(result).toBeNull();
  });

  test('propagates database uniqueness violations', async () => {
    const error = new Error('Duplicate appointment slot');
    error.code = '23505';
    error.constraint = 'appointments_doctor_slot_unique';

    pool.query.mockRejectedValue(error);

    await expect(createAppointment(7, booking)).rejects.toMatchObject({
      code: '23505',
      constraint: 'appointments_doctor_slot_unique',
    });
  });

  test('propagates unexpected database errors', async () => {
    pool.query.mockRejectedValue(new Error('Database unavailable'));

    await expect(createAppointment(7, booking)).rejects.toThrow('Database unavailable');
  });
});
