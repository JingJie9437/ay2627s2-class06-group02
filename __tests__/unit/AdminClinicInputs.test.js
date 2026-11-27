const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../src/models/db', () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));

jest.mock('../../src/models/User.model', () => ({
  findUserById: jest.fn(),
}));

const pool = require('../../src/models/db');
const { findUserById } = require('../../src/models/User.model');
const app = require('../../src/app');
const { createSchedule, updateSchedule } = require('../../src/models/DoctorSchedule.model');
const { validateWorkingPeriod } = require('../../src/validators/workingPeriod.validator');

const testSecret = 'qnext-clinic-input-validation-test';
const adminToken = jwt.sign({ sub: '1', role: 'ADMIN' }, testSecret);
const services = '/api/admin/services';
const doctors = '/api/admin/doctors';
const schedules = '/api/admin/doctor-schedules';
const outOfRange = 2_147_483_648;
const workingPeriod = { date: '2099-06-01', start_time: '09:00', end_time: '10:00' };

beforeEach(() => {
  jest.replaceProperty(process, 'env', { ...process.env, JWT_SECRET: testSecret });
  findUserById.mockImplementation(async (id) => ({
    id,
    role: id === 1 ? 'ADMIN' : 'PATIENT',
    status: 'ACTIVE',
  }));
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  jest.useRealTimers();
});

function adminRequest(method, path) {
  return request(app)[method](path).set('Authorization', `Bearer ${adminToken}`);
}

test.each([services, doctors, schedules])('protects %s with the admin role', async (path) => {
  const patientToken = jwt.sign({ sub: '2', role: 'PATIENT' }, testSecret);
  await request(app).get(path).expect(401);
  await request(app).get(path).set('Authorization', `Bearer ${patientToken}`).expect(403);
  expect(pool.query).not.toHaveBeenCalled();
  expect(pool.connect).not.toHaveBeenCalled();
});

test.each([
  ['post', services],
  ['patch', `${services}/1`],
])('%s %s rejects durations above the PostgreSQL INTEGER range', async (method, path) => {
  const response = await adminRequest(method, path).send({
    name: 'Consultation',
    duration_minutes: outOfRange,
  });
  expect(response.status).toBe(400);
  expect(response.body.error).toContain('15, 30, 45 or 60');
  expect(pool.query).not.toHaveBeenCalled();
});

test.each([15, 30, 45, 60])('accepts a duration of %i minutes', async (duration) => {
  const service = { service_id: 1, duration_minutes: duration };
  pool.query.mockResolvedValueOnce({ rows: [service] });
  const response = await adminRequest('post', services).send({
    name: 'Consultation',
    duration_minutes: duration,
  });
  expect(response.status).toBe(201);
  expect(response.body).toEqual(service);
});

test.each([
  ['post', services],
  ['patch', `${services}/1`],
])('%s %s reports a duplicate service name as a conflict', async (method, path) => {
  pool.query.mockRejectedValueOnce(Object.assign(new Error('duplicate key'), { code: '23505' }));

  const response = await adminRequest(method, path).send({
    name: 'Existing consultation',
    duration_minutes: 30,
  });

  expect(response.status).toBe(409);
  expect(response.body.error).toBe('Service name already exists.');
});

test('reports a duplicate or unavailable doctor-service assignment as a conflict', async () => {
  pool.query.mockResolvedValueOnce({ rows: [] });

  const response = await adminRequest('post', `${doctors}/1/services`).send({ service_id: 2 });

  expect(response.status).toBe(409);
  expect(response.body.error).toMatch(
    /Assignment already exists, or doctor\/service is unavailable/,
  );
  expect(pool.query).toHaveBeenCalledTimes(1);
});

test.each(['2147483648', '1e2', '1&serviceId=2'])(
  'rejects invalid public doctor-filter service ID %s before querying PostgreSQL',
  async (parameter) => {
    await request(app).get(`/api/doctors?serviceId=${parameter}`).expect(400);
    expect(pool.query).not.toHaveBeenCalled();
  },
);

test.each([
  ['patch', `${services}/${outOfRange}`, { is_active: false }],
  ['patch', `${doctors}/${outOfRange}`, { is_active: false }],
  ['get', `${doctors}/${outOfRange}/services`, null],
  ['post', `${doctors}/1/services`, { service_id: outOfRange }],
  ['get', `${schedules}?doctorId=${outOfRange}`, null],
  ['get', `${schedules}?doctorId=1&doctorId=1`, null],
  ['post', schedules, { doctor_id: outOfRange, ...workingPeriod }],
  ['put', `${schedules}/${outOfRange}`, workingPeriod],
  ['delete', `${schedules}/${outOfRange}`, null],
])('%s %s rejects an invalid ID before querying the database', async (method, path, body) => {
  const req = adminRequest(method, path);
  const response = await (body ? req.send(body) : req);
  expect(response.status).toBe(400);
  expect(response.body.error).toMatch(/^Invalid .* ID\.$/);
  expect(pool.query).not.toHaveBeenCalled();
  expect(pool.connect).not.toHaveBeenCalled();
});

test.each([
  ['post', schedules],
  ['put', `${schedules}/1`],
])('%s %s rejects a past working date before opening a transaction', async (method, path) => {
  const response = await adminRequest(method, path).send({
    ...workingPeriod,
    doctor_id: 1,
    date: '2000-01-01',
  });
  expect(response.status).toBe(400);
  expect(response.body.error).toContain('Singapore time');
  expect(pool.connect).not.toHaveBeenCalled();
});

test('a date becomes past at Singapore midnight', () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-11-26T15:59:59Z'));
  expect(validateWorkingPeriod('2026-11-26', '09:00', '10:00')).toBeNull();

  jest.setSystemTime(new Date('2026-11-26T16:00:00Z'));
  expect(validateWorkingPeriod('2026-11-26', '09:00', '10:00')).toMatch(/today or later/);
  expect(validateWorkingPeriod('2026-11-27', '09:00', '10:00')).toBeNull();
});

test.each([
  ['2027-02-29', '09:00', '10:00', 'valid date'],
  ['0000-06-01', '09:00', '10:00', 'valid date'],
  ['2099-06-01', '24:00', '10:00', 'HH:MM'],
  ['2099-06-01', '10:00', '10:00', 'earlier than end time'],
])('rejects the invalid working period %s %s–%s', (date, start, end, message) => {
  expect(validateWorkingPeriod(date, start, end)).toContain(message);
});

test.each([
  [null, [], 503],
  ['appointments', [{ appointment_id: 8 }], 409],
  ['appointments', [], 200],
])('doctor deletion checks booking history (%p, %p)', async (table, appointments, status) => {
  const client = {
    query: jest.fn().mockResolvedValue({ rows: [] }),
    release: jest.fn(),
  };
  client.query
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ doctor_id: 1 }] })
    .mockResolvedValueOnce({ rows: [{ table_name: table }] })
    .mockResolvedValueOnce({ rows: appointments });
  pool.connect.mockResolvedValueOnce(client);

  const response = await adminRequest('delete', `${doctors}/1`);
  expect(response.status).toBe(status);
  const writes = client.query.mock.calls
    .map(([sql]) => sql)
    .filter((sql) => sql.startsWith('DELETE'));
  expect(writes).toHaveLength(status === 200 ? 3 : 0);
  expect(client.query).toHaveBeenLastCalledWith(status === 200 ? 'COMMIT' : 'ROLLBACK');
  expect(client.release).toHaveBeenCalledTimes(1);
});

test.each([
  ['creating', createSchedule],
  ['editing', updateSchedule],
])('rechecks the date after locking the doctor when %s a schedule', async (_action, save) => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-11-26T15:59:59Z'));
  const client = {
    query: jest.fn(async (sql) => {
      if (sql.includes('FROM doctors') && sql.includes('FOR UPDATE')) {
        jest.setSystemTime(new Date('2026-11-26T16:00:00Z'));
      }
      return { rows: [{ doctor_id: 1, schedule_id: 1, is_active: true }] };
    }),
    release: jest.fn(),
  };
  pool.connect.mockResolvedValueOnce(client);

  await expect(save(1, '2026-11-26', '09:00', '10:00')).rejects.toMatchObject({
    status: 400,
    message: expect.stringContaining('Singapore time'),
  });
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.query.mock.calls.some(([sql]) => /^(INSERT|UPDATE)/.test(sql))).toBe(false);
  expect(client.release).toHaveBeenCalledTimes(1);
});

test.each([25, 75, '30'])(
  'rejects a non-preset duration %p on create and edit',
  async (duration) => {
    const body = { name: 'Consultation', duration_minutes: duration };
    expect((await adminRequest('post', services).send(body)).status).toBe(400);
    expect((await adminRequest('patch', `${services}/1`).send(body)).status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  },
);

test.each(['put', 'delete'])(
  '%s rolls back without changing a schedule if the booking query fails',
  async (method) => {
    const client = {
      query: jest.fn(async (sql) => {
        if (sql.includes('to_regclass')) return { rows: [{ appointments: 'appointments' }] };
        if (sql.includes('JOIN appointments')) throw new Error('Booking lookup failed');
        return { rows: [{ doctor_id: 1, schedule_id: 1, is_active: true }] };
      }),
      release: jest.fn(),
    };
    pool.connect.mockResolvedValueOnce(client);
    const operation = adminRequest(method, `${schedules}/1`);

    const response = await (method === 'put' ? operation.send(workingPeriod) : operation);

    expect(response.status).toBe(500);
    expect(client.query.mock.calls.some(([sql]) => /^(UPDATE|DELETE)/.test(sql))).toBe(false);
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  },
);

test.each([
  ['clinic-only database', null, [], 200],
  ['schedule without overlapping bookings', 'appointments', [], 200],
  ['schedule with a booking excluded by the edit', 'appointments', [{}], 409],
])('editing a %s checks the original working period', async (_label, table, bookings, status) => {
  const updated = { schedule_id: 1, ...workingPeriod };
  const client = {
    query: jest.fn(async (sql) => {
      if (sql.includes('to_regclass')) return { rows: [{ appointments: table }] };
      if (sql.includes('JOIN appointments')) return { rows: bookings };
      if (sql.includes('schedule_id <>')) return { rows: [] };
      if (sql.startsWith('UPDATE')) return { rows: [updated] };
      return { rows: [{ doctor_id: 1, schedule_id: 1, is_active: true }] };
    }),
    release: jest.fn(),
  };
  pool.connect.mockResolvedValueOnce(client);

  const response = await adminRequest('put', `${schedules}/1`).send(workingPeriod);

  expect(response.status).toBe(status);
  const queries = client.query.mock.calls;
  const lookupIndex = queries.findIndex(([sql]) => sql.includes('JOIN appointments'));
  if (table) {
    expect(lookupIndex).toBeGreaterThan(0);
    expect(queries[lookupIndex][1]).toEqual([
      1,
      workingPeriod.date,
      workingPeriod.start_time,
      workingPeriod.end_time,
    ]);
    const queriesBeforeLookup = queries.slice(0, lookupIndex);
    expect(
      queriesBeforeLookup.some(
        ([sql]) => sql.includes('FROM doctors') && sql.includes('FOR UPDATE'),
      ),
    ).toBe(true);
  } else {
    expect(lookupIndex).toBe(-1);
  }
  if (status === 409) {
    expect(response.body.error).toBe(
      'Cannot change working hours that contain existing appointments.',
    );
    expect(queries.some(([sql]) => sql.startsWith('UPDATE'))).toBe(false);
  } else {
    expect(response.body).toEqual(updated);
    expect(queries.some(([sql]) => sql.startsWith('UPDATE'))).toBe(true);
  }
  expect(client.query).toHaveBeenLastCalledWith(status === 200 ? 'COMMIT' : 'ROLLBACK');
  expect(client.release).toHaveBeenCalledTimes(1);
});

test.each([
  ['clinic-only database', null, [], 200],
  ['no overlapping bookings', 'appointments', [], 200],
  ['overlapping booking', 'appointments', [{}], 409],
])(
  'deleting a past schedule with %s protects existing bookings',
  async (_label, table, bookings, status) => {
    const schedule = { schedule_id: 1, doctor_id: 1, date: '1111-01-01' };
    const client = {
      query: jest.fn(async (sql) => {
        if (sql.includes('to_regclass')) return { rows: [{ appointments: table }] };
        if (sql.includes('JOIN appointments')) return { rows: bookings };
        return { rows: [schedule] };
      }),
      release: jest.fn(),
    };
    pool.connect.mockResolvedValueOnce(client);

    const response = await adminRequest('delete', `${schedules}/1`);

    expect(response.status).toBe(status);
    const queries = client.query.mock.calls;
    const lookup = queries.find(([sql]) => sql.includes('JOIN appointments'));
    expect(Boolean(lookup)).toBe(Boolean(table));
    if (lookup) expect(lookup[1]).toEqual([1, null, null, null]);
    expect(queries.some(([sql]) => sql.startsWith('DELETE'))).toBe(status === 200);
    if (status === 200) {
      expect(response.body.schedule).toEqual(schedule);
    } else {
      expect(response.body.error).toBe('Cannot delete a schedule with existing appointments.');
    }
    expect(client.query).toHaveBeenLastCalledWith(status === 200 ? 'COMMIT' : 'ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  },
);
