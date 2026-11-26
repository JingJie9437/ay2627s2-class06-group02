
jest.mock('../../src/models/db', () => ({
  query: jest.fn(),
  connect: jest.fn()
}));

const pool = require('../../src/models/db');

const {
  getAllServices,
  getActiveServices,
  createService,
  updateService
} = require('../../src/models/Service.model');

beforeEach(() => {
  jest.clearAllMocks();
});

describe('F03 Clinic Services Model', () => {
  test('returns all services for Admin', async () => {
    const services = [
      { service_id: 1, name: 'General Consultation', is_active: true },
      { service_id: 2, name: 'Health Screening', is_active: false }
    ];

    pool.query.mockResolvedValue({ rows: services });

    const result = await getAllServices();

    expect(result).toEqual(services);
    expect(pool.query).toHaveBeenCalledWith(
      'SELECT * FROM services ORDER BY service_id'
    );
  });

  test('retrieves only active services for patients', async () => {
    const services = [
      { service_id: 1, name: 'General Consultation', is_active: true }
    ];

    pool.query.mockResolvedValue({ rows: services });

    const result = await getActiveServices();

    expect(result).toEqual(services);
    expect(pool.query).toHaveBeenCalledWith(
      'SELECT * FROM services WHERE is_active = TRUE ORDER BY name'
    );
  });

  test('creates a new clinic service', async () => {
    const service = {
      service_id: 3,
      name: 'Health Screening',
      description: 'Basic health screening',
      duration_minutes: 30
    };

    pool.query.mockResolvedValue({ rows: [service] });

    const result = await createService(
      'Health Screening',
      'Basic health screening',
      30
    );

    expect(result).toEqual(service);
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO services'),
      ['Health Screening', 'Basic health screening', 30]
    );
  });

  test('updates an existing service duration', async () => {
    const updatedService = {
      service_id: 3,
      name: 'Health Screening',
      description: 'Basic health screening',
      duration_minutes: 45
    };

    pool.query.mockResolvedValue({ rows: [updatedService] });

    const result = await updateService(
      3,
      'Health Screening',
      'Basic health screening',
      45
    );

    expect(result.duration_minutes).toBe(45);
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE services'),
      ['Health Screening', 'Basic health screening', 45, 3]
    );
  });

  test('propagates database errors', async () => {
    pool.query.mockRejectedValue(new Error('Database unavailable'));

    await expect(getAllServices()).rejects.toThrow(
      'Database unavailable'
    );
  });
});
