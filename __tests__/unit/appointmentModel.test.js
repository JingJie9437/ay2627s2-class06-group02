jest.mock('../../src/models/db', () => ({
  query: jest.fn(),
}));

const pool = require('../../src/models/db');
const { createAppointment } = require('../../src/models/appointmentModel');

describe('Appointment Booking Validation', () => {
  const futureDate = '2099-12-31';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('rejects invalid user ID', async () => {
    await expect(createAppointment(0, 1, 1, futureDate, '10:00')).rejects.toThrow(
      'Invalid user, service, or doctor ID',
    );

    expect(pool.query).not.toHaveBeenCalled();
  });

  test('rejects invalid service ID', async () => {
    await expect(createAppointment(1, -1, 1, futureDate, '10:00')).rejects.toThrow(
      'Invalid user, service, or doctor ID',
    );

    expect(pool.query).not.toHaveBeenCalled();
  });

  test('rejects invalid doctor ID', async () => {
    await expect(createAppointment(1, 1, 0, futureDate, '10:00')).rejects.toThrow(
      'Invalid user, service, or doctor ID',
    );

    expect(pool.query).not.toHaveBeenCalled();
  });

  test('rejects invalid appointment date', async () => {
    await expect(createAppointment(1, 1, 1, '2099-02-30', '10:00')).rejects.toThrow(
      'Invalid appointment date',
    );

    expect(pool.query).not.toHaveBeenCalled();
  });

  test('rejects invalid appointment time', async () => {
    await expect(createAppointment(1, 1, 1, futureDate, '25:00')).rejects.toThrow(
      'Invalid appointment time',
    );

    expect(pool.query).not.toHaveBeenCalled();
  });

  test('rejects past appointments', async () => {
    await expect(createAppointment(1, 1, 1, '2020-01-01', '10:00')).rejects.toThrow(
      'Cannot book an appointment in the past',
    );

    expect(pool.query).not.toHaveBeenCalled();
  });

  test('creates a valid appointment', async () => {
    const mockAppointment = {
      appointment_id: 1,
      user_id: 1,
      service_id: 1,
      doctor_id: 1,
      appointment_date: futureDate,
      appointment_time: '10:00',
      status: 'BOOKED',
    };

    pool.query.mockResolvedValueOnce({
      rows: [mockAppointment],
    });

    const result = await createAppointment(1, 1, 1, futureDate, '10:00');

    expect(result).toEqual(mockAppointment);
    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO appointments'), [
      1,
      1,
      1,
      futureDate,
      '10:00',
    ]);
  });

  test('rejects duplicate doctor appointment slots', async () => {
    const duplicateError = new Error('Duplicate slot');
    duplicateError.code = '23505';
    duplicateError.constraint = 'appointments_doctor_slot_unique';

    pool.query.mockRejectedValueOnce(duplicateError);

    await expect(createAppointment(1, 1, 1, futureDate, '10:00')).rejects.toThrow(
      'This appointment slot is already booked',
    );
  });
});
