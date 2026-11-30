const pool = require('../../src/models/db');
const {
  getMyQueue,
  issueQueueTicket,
  moveQueueTicket,
  QUEUE_STATUSES,
  validateQueueStatusTransition,
} = require('../../src/models/Queue.model');

jest.mock('../../src/models/db', () => ({
  query: jest.fn(),
}));

describe('Queue.model - status transitions', () => {
  test('allows WAITING to CALLED', () => {
    expect(validateQueueStatusTransition(QUEUE_STATUSES.WAITING, QUEUE_STATUSES.CALLED)).toBe(true);
  });

  test('allows CALLED to COMPLETED', () => {
    expect(validateQueueStatusTransition(QUEUE_STATUSES.CALLED, QUEUE_STATUSES.COMPLETED)).toBe(
      true,
    );
  });

  test('rejects invalid transition and unknown status', () => {
    expect(() =>
      validateQueueStatusTransition(QUEUE_STATUSES.WAITING, QUEUE_STATUSES.COMPLETED),
    ).toThrow('Invalid queue transition');
    expect(() => validateQueueStatusTransition(QUEUE_STATUSES.WAITING, 'UNKNOWN')).toThrow(
      'Unknown queue status',
    );
  });
});

describe('Queue.model - issueQueueTicket', () => {
  test('allocates a service/day number using the supplied transaction client', async () => {
    const ticket = { ticket_id: 8, queue_number: 1, status: 'WAITING' };
    const client = {
      query: jest
        .fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ queue_date: '2026-11-15' }] })
        .mockResolvedValueOnce({ rows: [{ queue_number: 1 }] })
        .mockResolvedValueOnce({ rows: [ticket] }),
    };

    await expect(issueQueueTicket(client, { appointment_id: 4, service_id: 2 })).resolves.toEqual(
      ticket,
    );

    expect(client.query).toHaveBeenCalledTimes(4);
    expect(client.query.mock.calls[2][0]).toContain('ON CONFLICT (service_id, queue_date)');
    expect(client.query.mock.calls[3][1]).toEqual([4, 2, '2026-11-15', 1]);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('returns an existing ticket without allocating another number', async () => {
    const ticket = { ticket_id: 8, appointment_id: 4, status: 'WAITING' };
    const client = { query: jest.fn().mockResolvedValue({ rows: [ticket] }) };

    await expect(issueQueueTicket(client, { appointment_id: 4, service_id: 2 })).resolves.toEqual(
      ticket,
    );
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  test('requires a valid appointment and transaction client', async () => {
    await expect(issueQueueTicket(null, {})).rejects.toThrow('transaction client is required');
    await expect(issueQueueTicket({ query: jest.fn() }, {})).rejects.toThrow(
      'appointment id is required',
    );
  });

  test('supports appointmentId with doctorId from a doctor-scoped check-in', async () => {
    const ticket = { ticket_id: 9, appointment_id: 5, doctor_id: 2, queue_number: 1 };
    const client = {
      query: jest
        .fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ queue_date: '2026-11-15' }] })
        .mockResolvedValueOnce({ rows: [{ queue_number: 1 }] })
        .mockResolvedValueOnce({ rows: [ticket] }),
    };

    await expect(issueQueueTicket(client, { appointmentId: 5, doctorId: 2 })).resolves.toEqual(
      ticket,
    );
    expect(client.query.mock.calls[2][0]).toContain('doctor_id');
    expect(client.query.mock.calls[3][1]).toEqual([5, 2, '2026-11-15', 1]);
  });

  test('prefers the service-scoped schema when the appointment has both service and doctor ids', async () => {
    const ticket = { ticket_id: 10, appointment_id: 6, service_id: 3, queue_number: 1 };
    const client = {
      query: jest
        .fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ queue_date: '2026-11-15' }] })
        .mockResolvedValueOnce({ rows: [{ queue_number: 1 }] })
        .mockResolvedValueOnce({ rows: [ticket] }),
    };

    await expect(
      issueQueueTicket(client, {
        appointment_id: 6,
        service_id: 3,
        doctor_id: 2,
      }),
    ).resolves.toEqual(ticket);
    expect(client.query.mock.calls[2][0]).toContain('ON CONFLICT (service_id, queue_date)');
    expect(client.query.mock.calls[3][1]).toEqual([6, 3, '2026-11-15', 1]);
  });

  test('allocates a future appointment in its scheduled queue date', async () => {
    const ticket = { ticket_id: 11, appointment_id: 7, service_id: 3, queue_number: 1 };
    const client = {
      query: jest
        .fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ queue_date: '2026-12-01' }] })
        .mockResolvedValueOnce({ rows: [{ queue_number: 1 }] })
        .mockResolvedValueOnce({ rows: [ticket] }),
    };

    await expect(
      issueQueueTicket(client, {
        appointment_id: 7,
        service_id: 3,
        appointment_date: '2026-12-01',
      }),
    ).resolves.toEqual(ticket);
    expect(client.query.mock.calls[1]).toEqual(['SELECT $1::date AS queue_date', ['2026-12-01']]);
    expect(client.query.mock.calls[3][1]).toEqual([7, 3, '2026-12-01', 1]);
  });
});

describe('Queue.model - moveQueueTicket', () => {
  const appointment = { appointmentId: 4, serviceId: 2, appointmentDate: '2026-12-01' };

  test.each([{ rows: [] }, { rows: [{ queue_date: '2026-12-01' }] }])(
    'does not allocate a number for a missing ticket or a matching date',
    ({ rows }) => {
      const client = { query: jest.fn().mockResolvedValue({ rows }) };
      return moveQueueTicket(client, appointment).then(() =>
        expect(client.query).toHaveBeenCalledTimes(1),
      );
    },
  );

  test('keeps the ticket id and allocates a number for the new date', async () => {
    const client = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          rows: [{ ticket_id: 8, service_id: 2, status: 'WAITING', queue_date: '2026-11-30' }],
        })
        .mockResolvedValueOnce({ rows: [{ queue_number: 3 }] })
        .mockResolvedValueOnce({ rows: [] }),
    };
    await moveQueueTicket(client, appointment);
    expect(client.query).toHaveBeenNthCalledWith(2, expect.stringContaining('queue_counters'), [
      2,
      '2026-12-01',
    ]);
    expect(client.query).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('UPDATE queue_tickets'),
      [8, '2026-12-01', 3],
    );
  });
});

describe('Queue.model - getMyQueue', () => {
  afterEach(() => jest.clearAllMocks());

  test('returns the patient ticket and estimates wait from tickets ahead and service duration', async () => {
    pool.query
      .mockResolvedValueOnce({
        rows: [
          {
            ticket_id: 8,
            appointment_id: 4,
            service_id: 2,
            service_name: 'General Consultation',
            queue_date: '2026-11-15',
            queue_number: 15,
            status: 'WAITING',
            tickets_ahead: 2,
            service_duration_minutes: 15,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ queue_number: 12 }] });

    await expect(getMyQueue(3)).resolves.toMatchObject({
      ticketId: 8,
      serviceName: 'General Consultation',
      queueNumber: 15,
      nowCalling: 12,
      ticketsAhead: 2,
      estimatedWaitMinutes: 30,
    });
    expect(pool.query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('appointment.user_id = $1'),
      [3],
    );
    expect(pool.query.mock.calls[0][0]).toContain(
      "appointment.status IN ('CHECKED_IN', 'COMPLETED')",
    );
  });

  test('returns null when the patient has no ticket for the current clinic day', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });

    await expect(getMyQueue(3)).resolves.toBeNull();
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('does not present an estimate when the service duration is missing', async () => {
    pool.query
      .mockResolvedValueOnce({
        rows: [
          {
            ticket_id: 8,
            service_id: 2,
            queue_date: '2026-11-15',
            status: 'WAITING',
            tickets_ahead: 0,
            service_duration_minutes: null,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    await expect(getMyQueue(3)).resolves.toMatchObject({ estimatedWaitMinutes: null });
  });

  test('falls back to the doctor-scoped Member 4 queue schema', async () => {
    pool.query
      .mockRejectedValueOnce({ code: '42703', message: 'column does not exist' })
      .mockResolvedValueOnce({
        rows: [
          {
            ticket_id: 9,
            appointment_id: 5,
            service_id: 2,
            service_name: 'General Consultation',
            queue_date: '2026-11-15',
            queue_number: 15,
            status: 'WAITING',
            tickets_ahead: 2,
            service_duration_minutes: null,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ queue_number: 12 }] });

    await expect(getMyQueue(3)).resolves.toMatchObject({
      ticketId: 9,
      queueNumber: 15,
      nowCalling: 12,
      ticketsAhead: 2,
    });
  });
});
