jest.mock('../../src/services/notification.service', () => ({
  notifyAppointment: jest.fn(),
  lockPatient: jest.fn().mockResolvedValue(true),
}));
('use strict');

jest.mock('../../src/models/db', () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));

jest.mock('../../src/models/AppointmentAvailability.model', () => ({
  validateDoctorAvailability: jest.fn(),
}));
jest.mock('../../src/models/Queue.model', () => ({ moveQueueTicket: jest.fn() }));

const pool = require('../../src/models/db');

const { validateDoctorAvailability } = require('../../src/models/AppointmentAvailability.model');
const { moveQueueTicket } = require('../../src/models/Queue.model');

const {
  getPatientAppointments,
  cancelPatientAppointment,
  reschedulePatientAppointment,
} = require('../../src/models/AppointmentManagement.model');

describe('Appointment Management Model', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getPatientAppointments', () => {
    test('retrieves appointments belonging to the patient', async () => {
      const appointments = [
        {
          appointmentId: 12,
          userId: 7,
          serviceId: 1,
          doctorId: 2,
          appointmentDate: '2099-12-15',
          appointmentTime: '10:30:00',
          status: 'BOOKED',
        },
      ];

      pool.query.mockResolvedValue({ rows: appointments });

      const result = await getPatientAppointments(7);

      expect(result).toEqual(appointments);
      expect(pool.query).toHaveBeenCalledTimes(1);

      const [sql, params] = pool.query.mock.calls[0];

      expect(sql).toMatch(/SELECT/i);
      expect(sql).toMatch(/WHERE appointments\.user_id = \$1/i);
      expect(params).toEqual([7]);
    });

    test('returns an empty array when no appointments exist', async () => {
      pool.query.mockResolvedValue({ rows: [] });

      const result = await getPatientAppointments(7);

      expect(result).toEqual([]);
    });

    test('propagates database errors', async () => {
      pool.query.mockRejectedValue(new Error('Database unavailable'));

      await expect(getPatientAppointments(7)).rejects.toThrow('Database unavailable');
    });
  });

  describe('cancelPatientAppointment', () => {
    let client;

    beforeEach(() => {
      client = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
      pool.connect.mockResolvedValue(client);
    });

    test('cancels an eligible appointment belonging to the patient', async () => {
      const cancelledAppointment = {
        appointmentId: 12,
        userId: 7,
        serviceId: 1,
        doctorId: 2,
        appointmentDate: '2099-12-15',
        appointmentTime: '10:30:00',
        status: 'CANCELLED',
      };

      client.query.mockResolvedValue({ rows: [cancelledAppointment] });

      const result = await cancelPatientAppointment(7, 12);

      expect(result).toEqual(cancelledAppointment);
      expect(client.query).toHaveBeenCalledTimes(4);
      expect(client.query).toHaveBeenNthCalledWith(1, 'BEGIN');
      expect(client.query).toHaveBeenLastCalledWith('COMMIT');
      expect(client.release).toHaveBeenCalledTimes(1);

      const [sql, params] = client.query.mock.calls[2];

      expect(sql).toMatch(/UPDATE appointments/i);
      expect(sql).toMatch(/SET status = 'CANCELLED'/i);
      expect(sql).toMatch(/appointment_id = \$1/i);
      expect(sql).toMatch(/user_id = \$2/i);
      expect(sql).toMatch(/status = 'BOOKED'/i);
      expect(sql).toMatch(/Asia\/Singapore/i);
      expect(sql).toMatch(/RETURNING/i);
      expect(params).toEqual([12, 7]);
    });

    test('returns null when the appointment is not eligible', async () => {
      const result = await cancelPatientAppointment(7, 12);

      expect(result).toBeNull();
      expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    test('uses parameterized SQL to enforce patient ownership', async () => {
      await cancelPatientAppointment(99, 12);

      const [sql, params] = client.query.mock.calls[1];

      expect(sql).toMatch(/user_id = \$2/i);
      expect(params).toEqual([12, 99]);
    });

    test('propagates cancellation database errors', async () => {
      client.query
        .mockResolvedValueOnce({ rows: [] })
        .mockRejectedValueOnce(new Error('Database unavailable'));

      await expect(cancelPatientAppointment(7, 12)).rejects.toThrow('Database unavailable');
      expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    test('propagates cancellation connection errors without releasing an unacquired client', async () => {
      const error = new Error('Connection unavailable');
      pool.connect.mockRejectedValue(error);
      await expect(cancelPatientAppointment(7, 12)).rejects.toBe(error);
      expect(client.query).not.toHaveBeenCalled();
      expect(client.release).not.toHaveBeenCalled();
    });
  });

  describe('reschedulePatientAppointment', () => {
    let client;

    const existingAppointment = {
      appointment_id: 12,
      service_id: 1,
      doctor_id: 2,
    };

    const updatedAppointment = {
      appointmentId: 12,
      userId: 7,
      serviceId: 1,
      doctorId: 2,
      appointmentDate: '2099-12-16',
      appointmentTime: '11:00:00',
      status: 'BOOKED',
    };

    beforeEach(() => {
      client = {
        query: jest.fn(),
        release: jest.fn(),
      };

      pool.connect.mockResolvedValue(client);

      client.query.mockImplementation(async (sql) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          return { rows: [] };
        }

        if (sql.includes('FROM users')) {
          return { rows: [{ user_id: 7 }] };
        }

        if (sql.includes('SELECT service_id, doctor_id')) {
          return { rows: [existingAppointment] };
        }

        if (sql.includes('AS is_future')) {
          return { rows: [{ is_future: true }] };
        }

        if (sql.includes('FROM doctors') && sql.includes('FOR UPDATE')) {
          return { rows: [{ doctor_id: 2 }] };
        }

        if (sql.includes('UPDATE appointments')) {
          return { rows: [updatedAppointment] };
        }

        throw new Error('Unexpected SQL query');
      });

      validateDoctorAvailability.mockResolvedValue({
        durationMinutes: 30,
      });
    });

    test('reschedules an eligible appointment successfully', async () => {
      const result = await reschedulePatientAppointment(7, 12, '2099-12-16', '11:00');

      expect(result).toEqual(updatedAppointment);
      expect(pool.connect).toHaveBeenCalledTimes(1);

      expect(client.query.mock.calls[0][0]).toBe('BEGIN');

      const calls = client.query.mock.calls.map(([sql]) => sql);
      const doctorLockIndex = calls.findIndex(
        (sql) => sql.includes('FROM doctors') && sql.includes('FOR UPDATE'),
      );
      const appointmentLockIndex = calls.findIndex(
        (sql) => sql.includes('FROM appointments') && sql.includes('FOR UPDATE'),
      );
      expect(doctorLockIndex).toBeGreaterThan(-1);
      expect(appointmentLockIndex).toBeGreaterThan(doctorLockIndex);

      expect(validateDoctorAvailability).toHaveBeenCalledWith(client, {
        userId: 7,
        serviceId: 1,
        doctorId: 2,
        appointmentDate: '2099-12-16',
        appointmentTime: '11:00',
        excludeAppointmentId: 12,
      });

      const updateCall = client.query.mock.calls.find(([sql]) =>
        sql.includes('UPDATE appointments'),
      );

      expect(updateCall[1]).toEqual([12, 7, '2099-12-16', '11:00', 30]);
      expect(moveQueueTicket).toHaveBeenCalledWith(client, updatedAppointment);

      expect(client.query).toHaveBeenCalledWith('COMMIT');
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    test('rejects appointments not belonging to the patient', async () => {
      client.query.mockImplementation(async (sql) => {
        if (sql.includes('FROM users')) {
          return { rows: [{ user_id: 99 }] };
        }
        if (sql.includes('SELECT service_id, doctor_id')) {
          return { rows: [] };
        }

        return { rows: [] };
      });

      const result = await reschedulePatientAppointment(99, 12, '2099-12-16', '11:00');

      expect(result).toBeNull();
      expect(validateDoctorAvailability).not.toHaveBeenCalled();
      expect(client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    test('rejects appointment times that are no longer in the future', async () => {
      const originalQuery = client.query.getMockImplementation();

      client.query.mockImplementation(async (sql, params) => {
        if (sql.includes('AS is_future')) {
          return { rows: [{ is_future: false }] };
        }

        return originalQuery(sql, params);
      });

      await expect(
        reschedulePatientAppointment(7, 12, '2099-12-16', '11:00'),
      ).rejects.toMatchObject({
        status: 400,
        message: 'Appointments require at least 15 minutes of advance notice.',
      });

      expect(validateDoctorAvailability).not.toHaveBeenCalled();
      expect(client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    test('rejects appointments when the doctor is unavailable', async () => {
      const error = new Error('Doctor already has an overlapping appointment.');
      error.status = 409;

      validateDoctorAvailability.mockRejectedValue(error);

      await expect(
        reschedulePatientAppointment(7, 12, '2099-12-16', '11:00'),
      ).rejects.toMatchObject({
        status: 409,
      });

      expect(client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(client.query).not.toHaveBeenCalledWith('COMMIT');
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    test('rolls back and releases the connection after database errors', async () => {
      const error = new Error('Database unavailable');

      validateDoctorAvailability.mockRejectedValue(error);

      await expect(reschedulePatientAppointment(7, 12, '2099-12-16', '11:00')).rejects.toThrow(
        'Database unavailable',
      );

      expect(client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    test('converts unique appointment conflicts into HTTP 409 errors', async () => {
      const error = new Error('Duplicate appointment');
      error.code = '23505';
      error.constraint = 'appointments_active_doctor_slot_unique';

      validateDoctorAvailability.mockRejectedValue(error);

      await expect(
        reschedulePatientAppointment(7, 12, '2099-12-16', '11:00'),
      ).rejects.toMatchObject({
        status: 409,
        message: 'Doctor already has an appointment at this time.',
      });

      expect(client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    test.each([
      ['inactive patient', 'FROM users', { rows: [] }, 403],
      ['missing doctor', 'FROM doctors', { rows: [] }, 409],
      [
        'changed appointment doctor',
        'FOR UPDATE',
        { rows: [{ service_id: 1, doctor_id: 99 }] },
        409,
      ],
    ])('rejects %s after rechecking transaction state', async (_name, fragment, result, status) => {
      const originalQuery = client.query.getMockImplementation();
      client.query.mockImplementation(async (sql, params) => {
        const matches =
          fragment === 'FOR UPDATE'
            ? sql.includes('FROM appointments') && sql.includes(fragment)
            : sql.includes(fragment);
        return matches ? result : originalQuery(sql, params);
      });
      await expect(
        reschedulePatientAppointment(7, 12, '2099-12-16', '11:00'),
      ).rejects.toMatchObject({ status });
      expect(validateDoctorAvailability).not.toHaveBeenCalled();
      expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
      expect(client.query).not.toHaveBeenCalledWith('COMMIT');
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    test.each(['locked appointment', 'update'])(
      'rolls back when the %s is no longer eligible',
      async (stage) => {
        const originalQuery = client.query.getMockImplementation();
        client.query.mockImplementation(async (sql, params) => {
          if (
            (stage === 'locked appointment' &&
              sql.includes('FROM appointments') &&
              sql.includes('FOR UPDATE')) ||
            (stage === 'update' && sql.includes('UPDATE appointments'))
          )
            return { rows: [] };
          return originalQuery(sql, params);
        });
        await expect(
          reschedulePatientAppointment(7, 12, '2099-12-16', '11:00'),
        ).resolves.toBeNull();
        expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
        expect(client.query).not.toHaveBeenCalledWith('COMMIT');
        expect(client.release).toHaveBeenCalledTimes(1);
      },
    );

    test('propagates a connection failure without releasing an unacquired connection', async () => {
      const error = new Error('Connection unavailable');
      pool.connect.mockRejectedValue(error);
      await expect(reschedulePatientAppointment(7, 12, '2099-12-16', '11:00')).rejects.toBe(error);
      expect(client.query).not.toHaveBeenCalled();
      expect(client.release).not.toHaveBeenCalled();
    });
  });
});
