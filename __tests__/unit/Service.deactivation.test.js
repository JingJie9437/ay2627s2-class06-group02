jest.mock('../../src/models/db', () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));

const pool = require('../../src/models/db');

const { deactivateService } = require('../../src/models/Service.model');

let client;

beforeEach(() => {
  jest.clearAllMocks();

  client = {
    query: jest.fn(),
    release: jest.fn(),
  };

  pool.connect.mockResolvedValue(client);
});

describe('F03 Service Deactivation Protection', () => {
  test('rejects deactivation when appointment table is missing', async () => {
    client.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        rows: [{ service_id: 1, is_active: true }],
      })
      .mockResolvedValueOnce({
        rows: [{ table_name: null }],
      })
      .mockResolvedValueOnce({});

    await expect(deactivateService(1)).rejects.toMatchObject({
      status: 503,
    });

    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalled();
  });

  test('rejects deactivation when future bookings exist', async () => {
    client.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        rows: [{ service_id: 1, is_active: true }],
      })
      .mockResolvedValueOnce({
        rows: [{ table_name: 'appointments' }],
      })
      .mockResolvedValueOnce({
        rows: [{ appointment_id: 10 }],
      })
      .mockResolvedValueOnce({});

    await expect(deactivateService(1)).rejects.toMatchObject({
      status: 409,
    });

    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalled();
  });

  test('allows deactivation when no future bookings exist', async () => {
    const inactiveService = {
      service_id: 1,
      name: 'General Consultation',
      is_active: false,
    };

    client.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        rows: [{ service_id: 1, is_active: true }],
      })
      .mockResolvedValueOnce({
        rows: [{ table_name: 'appointments' }],
      })
      .mockResolvedValueOnce({
        rows: [],
      })
      .mockResolvedValueOnce({
        rows: [inactiveService],
      })
      .mockResolvedValueOnce({});

    const result = await deactivateService(1);

    expect(result.is_active).toBe(false);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalled();
  });

  test('returns null when service does not exist', async () => {
    client.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        rows: [],
      })
      .mockResolvedValueOnce({});

    const result = await deactivateService(999);

    expect(result).toBeNull();
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalled();
  });
});
