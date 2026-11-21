'use strict';

jest.mock('../../src/models/db', () => ({
  query: jest.fn(),
}));

const pool = require('../../src/models/db');

const {
  getPatientAppointments,
  cancelPatientAppointment,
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
      expect(sql).toMatch(/WHERE user_id = \$1/i);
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

      pool.query.mockResolvedValue({ rows: [cancelledAppointment] });

      const result = await cancelPatientAppointment(7, 12);

      expect(result).toEqual(cancelledAppointment);
      expect(pool.query).toHaveBeenCalledTimes(1);

      const [sql, params] = pool.query.mock.calls[0];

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
      pool.query.mockResolvedValue({ rows: [] });

      const result = await cancelPatientAppointment(7, 12);

      expect(result).toBeNull();
    });

    test('uses parameterized SQL to enforce patient ownership', async () => {
      pool.query.mockResolvedValue({ rows: [] });

      await cancelPatientAppointment(99, 12);

      const [sql, params] = pool.query.mock.calls[0];

      expect(sql).toMatch(/user_id = \$2/i);
      expect(params).toEqual([12, 99]);
    });

    test('propagates cancellation database errors', async () => {
      pool.query.mockRejectedValue(new Error('Database unavailable'));

      await expect(cancelPatientAppointment(7, 12)).rejects.toThrow('Database unavailable');
    });
  });
});
