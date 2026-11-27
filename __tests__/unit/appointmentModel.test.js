jest.mock('../../src/models/db', () => ({
  connect: jest.fn(),
  query: jest.fn(),
}));
jest.mock('../../src/models/Queue.model', () => ({
  issueQueueTicket: jest.fn(),
}));

const pool = require('../../src/models/db');
const { issueQueueTicket } = require('../../src/models/Queue.model');
const { createAppointment } = require('../../src/models/appointmentModel');

describe('Appointment Booking Validation', () => {
  const futureDate = '2099-12-31';
  let client;

  beforeEach(() => {
    jest.clearAllMocks();
    client = {
      query: jest.fn(),
      release: jest.fn(),
    };
    pool.connect.mockResolvedValue(client);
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

    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [mockAppointment] })
      .mockResolvedValueOnce({ rows: [] });
    issueQueueTicket.mockResolvedValueOnce({
      ticket_id: 1,
      appointment_id: mockAppointment.appointment_id,
      status: 'WAITING',
    });

    const result = await createAppointment(1, 1, 1, futureDate, '10:00');

    expect(result).toEqual(mockAppointment);
    expect(pool.connect).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenNthCalledWith(1, 'BEGIN');
    expect(client.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('INSERT INTO appointments'),
      [1, 1, 1, futureDate, '10:00'],
    );
    expect(issueQueueTicket).toHaveBeenCalledWith(client, mockAppointment);
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('rejects duplicate doctor appointment slots', async () => {
    const duplicateError = new Error('Duplicate slot');
    duplicateError.code = '23505';
    duplicateError.constraint = 'appointments_doctor_slot_unique';

    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(duplicateError)
      .mockResolvedValueOnce({ rows: [] });

    await expect(createAppointment(1, 1, 1, futureDate, '10:00')).rejects.toThrow(
      'This appointment slot is already booked',
    );
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(issueQueueTicket).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('rolls back the appointment if ticket allocation fails', async () => {
    const appointment = {
      appointment_id: 2,
      user_id: 1,
      service_id: 1,
      doctor_id: 1,
      appointment_date: futureDate,
      appointment_time: '10:00',
      status: 'BOOKED',
    };
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [appointment] })
      .mockResolvedValueOnce({ rows: [] });
    issueQueueTicket.mockRejectedValueOnce(new Error('counter unavailable'));

    await expect(createAppointment(1, 1, 1, futureDate, '10:00')).rejects.toThrow(
      'counter unavailable',
    );
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
