jest.mock('../../src/services/notification.service', () => ({
  notifyAppointment: jest.fn(),
  lockPatient: jest.fn().mockResolvedValue(true),
}));
('use strict');

jest.mock('../../src/models/db', () => ({
  connect: jest.fn(),
}));

jest.mock('../../src/models/AppointmentAvailability.model', () => ({
  validateDoctorAvailability: jest.fn(),
}));
jest.mock('../../src/models/Queue.model', () => ({ issueQueueTicket: jest.fn() }));

const pool = require('../../src/models/db');
const { validateDoctorAvailability } = require('../../src/models/AppointmentAvailability.model');
const { createAppointment } = require('../../src/models/AppointmentBooking.model');
const { issueQueueTicket } = require('../../src/models/Queue.model');

const booking = {
  serviceId: 1,
  doctorId: 2,
  appointmentDate: '2099-12-15',
  appointmentTime: '10:30',
};

describe('Appointment Booking Model', () => {
  let client;

  beforeEach(() => {
    jest.resetAllMocks();
    require('../../src/services/notification.service').lockPatient.mockResolvedValue(true);
    client = {
      query: jest.fn().mockResolvedValue({ rows: [] }),
      release: jest.fn(),
    };
    pool.connect.mockResolvedValue(client);
    validateDoctorAvailability.mockResolvedValue({ durationMinutes: 30 });
  });

  function mockValidPatientAndTime() {
    client.query
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ user_id: 7 }] })
      .mockResolvedValueOnce({ rows: [{ is_future: true }] });
  }

  function expectRollbackAndRelease() {
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.query).not.toHaveBeenCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalledTimes(1);
  }

  test('creates an appointment using parameterized SQL and commits the transaction', async () => {
    const createdAppointment = {
      appointmentId: 10,
      userId: 7,
      ...booking,
      appointmentTime: '10:30:00',
      status: 'BOOKED',
    };

    mockValidPatientAndTime();
    client.query.mockResolvedValueOnce({ rows: [createdAppointment] });

    const result = await createAppointment(7, booking);

    expect(result).toEqual(createdAppointment);
    expect(pool.connect).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledTimes(5);
    expect(client.query).toHaveBeenNthCalledWith(1, 'BEGIN');

    const [patientSql, patientParameters] = client.query.mock.calls[1];
    expect(patientSql).toContain('WHERE user_id = $1');
    expect(patientSql).toContain("role = 'PATIENT'");
    expect(patientSql).toContain("status = 'ACTIVE'");
    expect(patientParameters).toEqual([7]);

    expect(client.query).toHaveBeenNthCalledWith(3, expect.stringContaining('AS is_future'), [
      '2099-12-15',
      '10:30',
    ]);
    expect(validateDoctorAvailability).toHaveBeenCalledTimes(1);
    expect(validateDoctorAvailability).toHaveBeenCalledWith(client, { ...booking, userId: 7 });
    expect(validateDoctorAvailability.mock.invocationCallOrder[0]).toBeLessThan(
      client.query.mock.invocationCallOrder[3],
    );

    const [sql, parameters] = client.query.mock.calls[3];
    expect(sql).toContain('INSERT INTO appointments');
    expect(sql).toContain("VALUES ($1, $2, $3, $4::date, $5::time, $6, 'BOOKED')");
    expect(sql).toContain('RETURNING');
    expect(parameters).toEqual([7, 1, 2, '2099-12-15', '10:30', 30]);
    expect(issueQueueTicket).toHaveBeenCalledWith(client, createdAppointment);
    expect(issueQueueTicket.mock.invocationCallOrder[0]).toBeLessThan(
      client.query.mock.invocationCallOrder[4],
    );
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
    expect(client.query).not.toHaveBeenCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('rolls back the booking when ticket issuance fails', async () => {
    mockValidPatientAndTime();
    client.query.mockResolvedValueOnce({ rows: [{ appointmentId: 10, ...booking }] });
    issueQueueTicket.mockRejectedValueOnce(new Error('Queue unavailable'));

    await expect(createAppointment(7, booking)).rejects.toThrow('Queue unavailable');
    expectRollbackAndRelease();
  });

  test('rejects with HTTP 403 when no active patient is found', async () => {
    await expect(createAppointment(999, booking)).rejects.toMatchObject({
      status: 403,
      message: 'Active patient account not found.',
    });

    expect(client.query).toHaveBeenCalledTimes(3);
    expect(client.query).toHaveBeenNthCalledWith(1, 'BEGIN');
    expect(client.query).toHaveBeenNthCalledWith(2, expect.stringContaining('FROM users'), [999]);
    expect(validateDoctorAvailability).not.toHaveBeenCalled();
    expectRollbackAndRelease();
  });

  test('rejects appointment times that are no longer in the future', async () => {
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ user_id: 7 }] })
      .mockResolvedValueOnce({ rows: [{ is_future: false }] });

    await expect(createAppointment(7, booking)).rejects.toMatchObject({
      status: 400,
      message: 'Appointments require at least 15 minutes of advance notice.',
    });

    expect(client.query).toHaveBeenCalledTimes(4);
    expect(validateDoctorAvailability).not.toHaveBeenCalled();
    expectRollbackAndRelease();
  });

  test('rolls back when the doctor is unavailable', async () => {
    mockValidPatientAndTime();
    const error = new Error('Doctor already has an overlapping appointment.');
    error.status = 409;
    validateDoctorAvailability.mockRejectedValue(error);

    await expect(createAppointment(7, booking)).rejects.toBe(error);

    expect(validateDoctorAvailability).toHaveBeenCalledWith(client, { ...booking, userId: 7 });
    expect(client.query).toHaveBeenCalledTimes(4);
    expectRollbackAndRelease();
  });

  test('converts database uniqueness violations into HTTP 409 errors', async () => {
    mockValidPatientAndTime();
    const error = new Error('Duplicate appointment slot');
    error.code = '23505';
    error.constraint = 'appointments_doctor_slot_unique';
    client.query.mockRejectedValueOnce(error);

    await expect(createAppointment(7, booking)).rejects.toMatchObject({
      status: 409,
      message: 'Doctor already has an appointment at this time.',
    });

    expect(client.query).toHaveBeenNthCalledWith(
      4,
      expect.stringContaining('INSERT INTO appointments'),
      [7, 1, 2, '2099-12-15', '10:30', 30],
    );
    expectRollbackAndRelease();
  });

  test('rolls back and propagates unexpected database errors', async () => {
    mockValidPatientAndTime();
    const error = new Error('Database unavailable');
    client.query.mockRejectedValueOnce(error);

    await expect(createAppointment(7, booking)).rejects.toBe(error);

    expectRollbackAndRelease();
  });

  test('propagates connection failures without using or releasing an unacquired client', async () => {
    const error = new Error('Connection unavailable');
    pool.connect.mockRejectedValue(error);

    await expect(createAppointment(7, booking)).rejects.toBe(error);

    expect(pool.connect).toHaveBeenCalledTimes(1);
    expect(client.query).not.toHaveBeenCalled();
    expect(validateDoctorAvailability).not.toHaveBeenCalled();
    expect(client.release).not.toHaveBeenCalled();
  });
});
