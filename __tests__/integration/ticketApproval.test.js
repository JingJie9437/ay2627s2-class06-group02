const request = require('supertest');
const { randomInt, randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const app = require('../../src/app');
const pool = require('../../src/models/db');
const { issueQueueTicket } = require('../../src/models/Queue.model');

const clinicTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
}).format(new Date());
// Leave a buffer before the one-hour cancellation cutoff for the 17:30 fixture slot.
const testWithSameDaySlot = clinicTime < '16:25' ? test : test.skip;

describe('Member 3 ticket to Member 4 reception approval', () => {
  const api = request(app);
  const tag = randomUUID();
  const password = randomUUID();
  let serviceId;
  let doctorId;
  let admin;
  let patient;
  const users = [];
  const appointments = [];

  async function login(role) {
    const email = role.toLowerCase() + '.' + tag + '@example.test';
    const { rows } = await pool.query(
      'INSERT INTO users(full_name,email,phone,password_hash,role) VALUES($1,$2,$3,$4,$5) RETURNING user_id',
      [
        'Queue Test ' + role,
        email,
        String(randomInt(90000000, 100000000)),
        await bcrypt.hash(password, 4),
        role,
      ],
    );
    users.push(rows[0].user_id);
    const response = await api
      .post('/api/auth/login')
      .send({ identifier: email, password })
      .expect(200);
    return { id: rows[0].user_id, cookie: response.headers['set-cookie'][0].split(';')[0] };
  }

  async function booking(time) {
    const { rows } = await pool.query(
      `INSERT INTO appointments(user_id,service_id,doctor_id,appointment_date,appointment_time,duration_minutes)
       VALUES($1,$2,$3,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date,$4,15) RETURNING appointment_id`,
      [patient.id, serviceId, doctorId, time],
    );
    appointments.push(rows[0].appointment_id);
    return rows[0].appointment_id;
  }

  // Exercise the existing allocator against the service-based schema, independently of the patient UI.
  async function issue(id) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const ticket = await issueQueueTicket(client, { appointment_id: id, service_id: serviceId });
      await client.query('COMMIT');
      return ticket;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  const approve = (id) =>
    api.post('/api/admin/appointments/' + id + '/check-in').set('Cookie', admin.cookie);
  const call = (id) =>
    api
      .post('/api/admin/queue/call-next')
      .set('Cookie', admin.cookie)
      .send({ serviceId, ticketId: id });

  beforeAll(async () => {
    admin = await login('ADMIN');
    patient = await login('PATIENT');
    serviceId = (
      await pool.query(
        'INSERT INTO services(name,duration_minutes) VALUES($1,15) RETURNING service_id',
        [tag],
      )
    ).rows[0].service_id;
    doctorId = (
      await pool.query(
        "INSERT INTO doctors(name,specialisation) VALUES($1,'General') RETURNING doctor_id",
        [tag],
      )
    ).rows[0].doctor_id;
    await pool.query('INSERT INTO doctor_services (doctor_id,service_id) VALUES ($1,$2)', [
      doctorId,
      serviceId,
    ]);
    await pool.query(
      `INSERT INTO doctor_schedules (doctor_id,date,start_time,end_time)
       VALUES ($1,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date + 1,'08:00','18:00')`,
      [doctorId],
    );
  });

  afterAll(async () => {
    try {
      await pool.query('DELETE FROM queue_tickets WHERE appointment_id = ANY($1::int[])', [
        appointments,
      ]);
      await pool.query('DELETE FROM appointments WHERE appointment_id = ANY($1::int[])', [
        appointments,
      ]);
      await pool.query('DELETE FROM queue_counters WHERE service_id=$1', [serviceId]);
      await pool.query('DELETE FROM doctor_schedules WHERE doctor_id=$1', [doctorId]);
      await pool.query('DELETE FROM doctor_services WHERE doctor_id=$1', [doctorId]);
      await pool.query('DELETE FROM doctors WHERE doctor_id=$1', [doctorId]);
      await pool.query('DELETE FROM services WHERE service_id=$1', [serviceId]);
      await pool.query('DELETE FROM users WHERE user_id = ANY($1::int[])', [users]);
    } finally {
      await pool.end();
    }
  });

  test('booking allocates a scheduled-day ticket that is hidden until reception confirms check-in', async () => {
    const appointmentDate = (
      await pool.query(
        `SELECT ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date + 1)::text AS appointment_date`,
      )
    ).rows[0].appointment_date;
    const response = await api
      .post('/api/appointments')
      .set('Cookie', patient.cookie)
      .send({ serviceId, doctorId, appointmentDate, appointmentTime: '10:00' })
      .expect(201);
    const appointmentId = response.body.appointment.appointmentId;
    expect(Number.isInteger(appointmentId) && appointmentId > 0).toBe(true);
    appointments.push(appointmentId);

    expect(response.body.ticket).toBeUndefined();
    const { rows } = await pool.query(
      `SELECT ticket_id, queue_number, queue_date::text, status, checked_in_at
       FROM queue_tickets WHERE appointment_id = $1`,
      [appointmentId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      queue_date: appointmentDate,
      status: 'WAITING',
      checked_in_at: null,
    });
    await approve(appointmentId).expect(409);
    await api
      .patch(`/api/appointments/${appointmentId}`)
      .set('Cookie', patient.cookie)
      .send({ appointmentDate, appointmentTime: '10:30' })
      .expect(200);
    const currentTicket = () =>
      pool.query(
        `SELECT ticket_id, queue_number, queue_date::text, status, checked_in_at
         FROM queue_tickets WHERE appointment_id = $1`,
        [appointmentId],
      );
    expect((await currentTicket()).rows).toEqual(rows);
    await api
      .post(`/api/appointments/${appointmentId}/cancel`)
      .set('Cookie', patient.cookie)
      .expect(200);
    expect((await currentTicket()).rows).toEqual(rows);
    const patientQueue = await api.get('/api/queue/me').set('Cookie', patient.cookie).expect(200);
    expect(patientQueue.body.ticket).toBeNull();
  });

  testWithSameDaySlot(
    'cross-date rescheduling moves the original ticket and cancellation keeps it out of today’s queue',
    async () => {
      const {
        rows: [dates],
      } = await pool.query(
        `INSERT INTO doctor_schedules (doctor_id, date, start_time, end_time)
       VALUES ($1, (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date, '08:00', '18:00')
       RETURNING date::text AS today, (date + 1)::text AS tomorrow`,
        [doctorId],
      );
      const booked = await api
        .post('/api/appointments')
        .set('Cookie', patient.cookie)
        .send({ serviceId, doctorId, appointmentDate: dates.tomorrow, appointmentTime: '11:00' })
        .expect(201);
      const { appointmentId } = booked.body.appointment;
      appointments.push(appointmentId);
      const readTicket = () =>
        pool.query(
          'SELECT ticket_id, queue_date::text, queue_number FROM queue_tickets WHERE appointment_id = $1',
          [appointmentId],
        );
      const {
        rows: [before],
      } = await readTicket();
      expect(before.queue_date).toBe(dates.tomorrow);
      const changed = await api
        .patch(`/api/appointments/${appointmentId}`)
        .set('Cookie', patient.cookie)
        .send({ appointmentDate: dates.today, appointmentTime: '17:30' })
        .expect(200);
      expect(changed.body.appointment).toMatchObject({
        appointmentId,
        appointmentDate: dates.today,
      });
      const { rows: moved } = await readTicket();
      expect(moved).toHaveLength(1);
      expect(moved[0]).toMatchObject({ ticket_id: before.ticket_id, queue_date: dates.today });
      const {
        rows: [counter],
      } = await pool.query(
        'SELECT next_number FROM queue_counters WHERE service_id = $1 AND queue_date = $2',
        [serviceId, dates.today],
      );
      expect(counter.next_number).toBe(moved[0].queue_number + 1);

      const cancelled = await api
        .post(`/api/appointments/${appointmentId}/cancel`)
        .set('Cookie', patient.cookie)
        .expect(200);
      expect(cancelled.body.appointment.status).toBe('CANCELLED');
      expect((await readTicket()).rows).toEqual(moved);
      expect((await approve(appointmentId).expect(409)).body.error).toBe(
        'Only booked appointments can be checked in.',
      );
      expect(
        (await api.get('/api/queue/me').set('Cookie', patient.cookie).expect(200)).body.ticket,
      ).toBeNull();
      expect(
        (
          await api
            .get('/api/admin/queue')
            .query({ serviceId })
            .set('Cookie', admin.cookie)
            .expect(200)
        ).body.tickets,
      ).toEqual([]);
    },
  );

  test('approval keeps the same ticket through concurrent retries, call and completion', async () => {
    const earlier = await issue(await booking('09:00'));
    const id = await booking('09:30');
    await approve(id).expect(409);
    expect(
      (await pool.query('SELECT ticket_id FROM queue_tickets WHERE appointment_id=$1', [id]))
        .rowCount,
    ).toBe(0);
    const ticket = await issue(id);
    expect(ticket.checked_in_at).toBeNull();
    const expected = { ticket_id: ticket.ticket_id, queue_number: ticket.queue_number };
    const hiddenQueue = await api.get('/api/queue/me').set('Cookie', patient.cookie).expect(200);
    expect(hiddenQueue.body.ticket).toBeNull();
    await call(earlier.ticket_id).expect(409);
    const approvals = await Promise.all([approve(id).expect(200), approve(id).expect(200)]);
    for (const response of approvals) {
      expect(response.body.ticket).toMatchObject(expected);
      expect(response.body.ticket.checked_in_at).not.toBeNull();
    }
    const queue = await api
      .get('/api/admin/queue')
      .query({ serviceId })
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(queue.body.tickets.map((row) => row.ticket_id)).toEqual([ticket.ticket_id]);
    async function patientSees(status) {
      const response = await api.get('/api/queue/me').set('Cookie', patient.cookie).expect(200);
      expect(response.body.ticket).toMatchObject({
        ticketId: ticket.ticket_id,
        queueNumber: ticket.queue_number,
        status,
        ...(status === 'WAITING' ? { ticketsAhead: 0 } : {}),
      });
    }
    await patientSees('WAITING');
    const calls = await Promise.all([call(ticket.ticket_id), call(ticket.ticket_id)]);
    expect(calls.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(calls.find(({ status }) => status === 200).body.ticket).toMatchObject({
      ...expected,
      status: 'CALLED',
    });
    await patientSees('CALLED');
    await api
      .post('/api/admin/queue/' + ticket.ticket_id + '/complete')
      .set('Cookie', admin.cookie)
      .expect(200);
    await patientSees('COMPLETED');
    expect((await approve(id).expect(200)).body.ticket).toMatchObject({
      ...expected,
      status: 'COMPLETED',
    });
  });
});
