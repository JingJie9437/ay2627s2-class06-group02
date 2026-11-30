jest.mock('../../src/models/db', () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));

const pool = require('../../src/models/db');
const { deactivateDoctor } = require('../../src/models/Doctor.model');

let client;

beforeEach(() => {
  jest.clearAllMocks();

  client = {
    query: jest.fn(),
    release: jest.fn(),
  };

  pool.connect.mockResolvedValue(client);
});

describe('F04 Doctor Deactivation Protection', () => {
  test('returns null when doctor does not exist', async () => {
    client.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({});

    const result = await deactivateDoctor(999);

    expect(result).toBeNull();
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalled();
  });

  test('returns an already inactive doctor without changes', async () => {
    const doctor = {
      doctor_id: 1,
      name: 'Dr Tan',
      is_active: false,
    };

    client.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [doctor] })
      .mockResolvedValueOnce({});

    const result = await deactivateDoctor(1);

    expect(result).toEqual(doctor);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalled();
  });

  test('rejects deactivation when appointment table is missing', async () => {
    client.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        rows: [{ doctor_id: 1, is_active: true }],
      })
      .mockResolvedValueOnce({
        rows: [{ table_name: null }],
      })
      .mockResolvedValueOnce({});

    await expect(deactivateDoctor(1)).rejects.toMatchObject({
      status: 503,
    });

    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalled();
  });

  test('rejects deactivation when future bookings exist', async () => {
    client.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        rows: [{ doctor_id: 1, is_active: true }],
      })
      .mockResolvedValueOnce({
        rows: [{ table_name: 'appointments' }],
      })
      .mockResolvedValueOnce({
        rows: [{ appointment_id: 10 }],
      })
      .mockResolvedValueOnce({});

    await expect(deactivateDoctor(1)).rejects.toMatchObject({
      status: 409,
    });

    const bookingQuery = client.query.mock.calls.find(
      ([sql]) => typeof sql === 'string' && sql.includes('FROM appointments'),
    );

    expect(bookingQuery[0]).toContain('appointment_date + appointment_time');
    expect(bookingQuery[0]).toContain("status = 'BOOKED'");
    expect(bookingQuery[0]).toContain("status = 'CHECKED_IN'");
    expect(bookingQuery[0]).toContain('duration_minutes');

    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalled();
  });

  test('allows deactivation when there are no future bookings', async () => {
    const inactiveDoctor = {
      doctor_id: 1,
      name: 'Dr Tan',
      is_active: false,
    };

    client.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        rows: [{ doctor_id: 1, is_active: true }],
      })
      .mockResolvedValueOnce({
        rows: [{ table_name: 'appointments' }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [inactiveDoctor],
      })
      .mockResolvedValueOnce({});

    const result = await deactivateDoctor(1);

    expect(result.is_active).toBe(false);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalled();
  });
});
