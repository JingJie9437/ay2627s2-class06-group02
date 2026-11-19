const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const pool = require('../../src/models/db');

describe('Member 2 API Integration Tests', () => {
  afterAll(async () => {
    await pool.end();
  });

  test('GET /api/users/test returns 200', async () => {
    const response = await request(app).get('/api/users/test');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      message: 'Patient Profile API is working',
    });
  });

  test('GET /api/appointments/test returns 200', async () => {
    const response = await request(app).get('/api/appointments/test');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      message: 'Appointment Booking API is working',
    });
  });

  test('GET /api/users/me rejects requests without a token', async () => {
    const response = await request(app).get('/api/users/me');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: 'Please log in to continue.',
    });
  });

  test('PUT /api/users/me rejects requests without a token', async () => {
    const response = await request(app).put('/api/users/me').send({
      fullName: 'Test Patient',
      phone: '91234567',
    });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: 'Please log in to continue.',
    });
  });

  test('GET /api/users/me rejects ADMIN access', async () => {
    const token = jwt.sign({ role: 'ADMIN' }, process.env.JWT_SECRET, {
      subject: '1',
      expiresIn: '1h',
    });

    const response = await request(app)
      .get('/api/users/me')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      error: 'Patient access only',
    });
  });

  test('GET /api/users/me retrieves the authenticated patient', async () => {
    const { rows } = await pool.query(
      `INSERT INTO users
       (full_name, email, phone, password_hash, role)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING user_id AS id`,
      [
        'Test Patient',
        'member2-profile-test@example.com',
        '91234567',
        'test-only-password-hash',
        'PATIENT',
      ],
    );

    const patientId = rows[0].id;

    const token = jwt.sign({ role: 'PATIENT' }, process.env.JWT_SECRET, {
      subject: String(patientId),
      expiresIn: '1h',
    });

    const response = await request(app)
      .get('/api/users/me')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id: patientId,
      fullName: 'Test Patient',
      email: 'member2-profile-test@example.com',
      phone: '91234567',
      role: 'PATIENT',
    });

    expect(response.body).not.toHaveProperty('passwordHash');
  });

  test('PUT /api/users/me updates the authenticated patient', async () => {
    const { rows } = await pool.query(
      `INSERT INTO users
       (full_name, email, phone, password_hash, role)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING user_id AS id`,
      [
        'Original Patient',
        'member2-update-test@example.com',
        '92345678',
        'test-only-password-hash',
        'PATIENT',
      ],
    );

    const patientId = rows[0].id;

    const token = jwt.sign({ role: 'PATIENT' }, process.env.JWT_SECRET, {
      subject: String(patientId),
      expiresIn: '1h',
    });

    const response = await request(app)
      .put('/api/users/me')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fullName: 'Updated Patient',
        phone: '93456789',
      });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id: patientId,
      fullName: 'Updated Patient',
      phone: '93456789',
      role: 'PATIENT',
    });

    const result = await pool.query(
      `SELECT full_name AS "fullName", phone
     FROM users
     WHERE user_id = $1`,
      [patientId],
    );

    expect(result.rows[0].fullName).toBe('Updated Patient');
    expect(result.rows[0].phone).toBe('93456789');
  });

  test('POST /api/appointments rejects requests without a token', async () => {
    const response = await request(app).post('/api/appointments').send({
      serviceId: 1,
      doctorId: 1,
      date: '2030-12-15',
      time: '10:00',
    });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: 'Please log in to continue.',
    });
  });

  test('POST /api/appointments rejects ADMIN access', async () => {
    const token = jwt.sign({ role: 'ADMIN' }, process.env.JWT_SECRET, {
      subject: '1',
      expiresIn: '1h',
    });

    const response = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        serviceId: 1,
        doctorId: 1,
        date: '2030-12-15',
        time: '10:00',
      });

    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      error: 'Patient access only',
    });
  });

  test('POST /api/appointments creates an appointment for the authenticated patient', async () => {
    const { rows } = await pool.query(
      `INSERT INTO users
       (full_name, email, phone, password_hash, role)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING user_id AS id`,
      [
        'Booking Test Patient',
        'member2-booking-test@example.com',
        '94567890',
        'test-only-password-hash',
        'PATIENT',
      ],
    );

    const patientId = rows[0].id;

    const token = jwt.sign({ role: 'PATIENT' }, process.env.JWT_SECRET, {
      subject: String(patientId),
      expiresIn: '1h',
    });

    const response = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        serviceId: 1,
        doctorId: 1,
        date: '2030-12-15',
        time: '10:00',
      });

    expect(response.status).toBe(201);

    expect(response.body).toMatchObject({
      user_id: patientId,
      service_id: 1,
      doctor_id: 1,
      status: 'BOOKED',
    });

    const result = await pool.query(
      `SELECT *
   FROM appointments
   WHERE appointment_id = $1`,
      [response.body.appointment_id],
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].user_id).toBe(patientId);
    expect(result.rows[0].service_id).toBe(1);
    expect(result.rows[0].doctor_id).toBe(1);
    expect(result.rows[0].status).toBe('BOOKED');
  });

  test('POST /api/appointments prevents double booking', async () => {
    const { rows } = await pool.query(
      `INSERT INTO users
       (full_name, email, phone, password_hash, role)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING user_id AS id`,
      [
        'Double Booking Patient',
        'member2-double-booking@example.com',
        '95678901',
        'test-only-password-hash',
        'PATIENT',
      ],
    );

    const token = jwt.sign({ role: 'PATIENT' }, process.env.JWT_SECRET, {
      subject: String(rows[0].id),
      expiresIn: '1h',
    });

    const booking = {
      serviceId: 1,
      doctorId: 2,
      date: '2030-12-16',
      time: '11:00',
    };

    const firstResponse = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${token}`)
      .send(booking);

    expect(firstResponse.status).toBe(201);

    const secondResponse = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${token}`)
      .send(booking);

    expect(secondResponse.status).toBe(409);
    expect(secondResponse.body).toEqual({
      error: 'This appointment slot is already booked',
    });
  });
});
