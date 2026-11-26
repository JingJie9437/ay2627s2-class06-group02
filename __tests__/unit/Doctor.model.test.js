
jest.mock('../../src/models/db', () => ({
  query: jest.fn(),
  connect: jest.fn()
}));

const pool = require('../../src/models/db');

const {
  getAllDoctors,
  getActiveDoctors,
  getDoctorsByService,
  createDoctor,
  updateDoctor,
  getDoctorServices,
  assignDoctorToService
} = require('../../src/models/Doctor.model');

beforeEach(() => {
  jest.clearAllMocks();
});

describe('F04 Doctor Management Model', () => {
  test('returns all doctors for Admin', async () => {
    const doctors = [
      { doctor_id: 1, name: 'Dr Tan', is_active: true },
      { doctor_id: 2, name: 'Dr Lim', is_active: false }
    ];

    pool.query.mockResolvedValue({ rows: doctors });

    const result = await getAllDoctors();

    expect(result).toEqual(doctors);
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining('SELECT * FROM doctors')
    );
  });

  test('retrieves only active doctors', async () => {
    const doctors = [
      { doctor_id: 1, name: 'Dr Tan', is_active: true }
    ];

    pool.query.mockResolvedValue({ rows: doctors });

    const result = await getActiveDoctors();

    expect(result).toEqual(doctors);
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining('WHERE is_active = TRUE')
    );
  });

  test('retrieves active doctors assigned to a service', async () => {
    const doctors = [
      { doctor_id: 1, name: 'Dr Tan' }
    ];

    pool.query.mockResolvedValue({ rows: doctors });

    const result = await getDoctorsByService(1);

    expect(result).toEqual(doctors);
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining('JOIN doctor_services'),
      [1]
    );
  });

  test('creates a doctor profile', async () => {
    const doctor = {
      doctor_id: 3,
      name: 'Dr Lee',
      specialisation: 'General Practice',
      is_active: true
    };

    pool.query.mockResolvedValue({ rows: [doctor] });

    const result = await createDoctor(
      'Dr Lee',
      'General Practice'
    );

    expect(result).toEqual(doctor);
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO doctors'),
      ['Dr Lee', 'General Practice']
    );
  });

  test('updates a doctor profile', async () => {
    const doctor = {
      doctor_id: 1,
      name: 'Dr Tan',
      specialisation: 'Family Medicine'
    };

    pool.query.mockResolvedValue({ rows: [doctor] });

    const result = await updateDoctor(
      1,
      'Dr Tan',
      'Family Medicine'
    );

    expect(result.specialisation).toBe('Family Medicine');
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE doctors'),
      ['Dr Tan', 'Family Medicine', 1]
    );
  });

  test('retrieves services assigned to a doctor', async () => {
    const services = [
      { service_id: 1, name: 'General Consultation' }
    ];

    pool.query.mockResolvedValue({ rows: services });

    const result = await getDoctorServices(1);

    expect(result).toEqual(services);
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining('FROM doctor_services'),
      [1]
    );
  });

  test('assigns a doctor to a service', async () => {
    const assignment = {
      doctor_id: 1,
      service_id: 2
    };

    pool.query.mockResolvedValue({ rows: [assignment] });

    const result = await assignDoctorToService(1, 2);

    expect(result).toEqual(assignment);
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO doctor_services'),
      [1, 2]
    );
  });

  test('handles an existing doctor-service assignment', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const result = await assignDoctorToService(1, 2);

    expect(result).toBeNull();
  });
});
