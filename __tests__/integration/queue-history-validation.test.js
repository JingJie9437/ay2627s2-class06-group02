const request = require('supertest');
const { randomUUID } = require('node:crypto');
const app = require('../../src/app');
const { createNotification } = require('../../src/models/Notification.model');
const { pool, PASSWORD, createFixture, removeFixture } = require('../helpers/qnext.fixtures');

const clinicTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
}).format(new Date());
// Give the 19:00 appointment more than the required notice, with time for setup.
const testWithSameDaySlot = clinicTime < '18:40' ? test : test.skip;

afterAll(() => pool.end());

testWithSameDaySlot(
  'a real booking keeps its ticket and history through reception and patient account deletion',
  async () => {
    const fixture = await createFixture();
    try {
      const [patient, otherPatient, admin] = fixture.users.map(() => request.agent(app));
      let originalCookie;
      for (const [index, agent] of [patient, otherPatient, admin].entries()) {
        const login = await agent
          .post('/api/auth/login')
          .send({ identifier: fixture.users[index].email, password: PASSWORD })
          .expect(200);
        if (index === 0) originalCookie = login.headers['set-cookie'][0].split(';')[0];
      }

      const serviceId = fixture.service;
      const doctorId = fixture.doctors[0];
      const patientId = fixture.users[0].id;
      const {
        rows: [schedule],
      } = await pool.query(
        `INSERT INTO doctor_schedules (doctor_id, date, start_time, end_time)
         VALUES ($1, (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date, '18:00', '20:00')
         RETURNING date::text`,
        [doctorId],
      );
      const booked = await patient
        .post('/api/appointments')
        .send({ serviceId, doctorId, appointmentDate: schedule.date, appointmentTime: '19:00' })
        .expect(201);
      const { appointmentId } = booked.body.appointment;
      expect(appointmentId).toBeGreaterThan(0);
      expect(booked.body.ticket).toBeUndefined();

      const ticketForAppointment = () =>
        pool.query(
          'SELECT ticket_id, queue_number, queue_date::text, status FROM queue_tickets WHERE appointment_id = $1',
          [appointmentId],
        );
      const { rows: reserved } = await ticketForAppointment();
      expect(reserved).toHaveLength(1);
      expect(reserved[0].queue_date).toBe(schedule.date);
      const { ticket_id: ticketId, queue_number: queueNumber } = reserved[0];

      const historyPath = `/api/appointments/${appointmentId}/history`;
      const readHistory = async () =>
        (await patient.get(historyPath).expect(200)).body.map((event) => event.eventType);
      const patientTicket = async () =>
        (await patient.get('/api/queue/me').expect(200)).body.ticket;
      expect(await patientTicket()).toBeNull();
      expect(await readHistory()).toEqual(['BOOKED']);
      await otherPatient.get(historyPath).expect(404);
      await request(app).get(historyPath).expect(401);
      await admin.get(historyPath).expect(403);
      await patient.post(`/api/admin/appointments/${appointmentId}/check-in`).expect(403);

      const checkIn = await admin
        .post(`/api/admin/appointments/${appointmentId}/check-in`)
        .expect(200);
      expect(checkIn.body.ticket).toMatchObject({ ticket_id: ticketId, queue_number: queueNumber });
      expect(await patientTicket()).toMatchObject({ ticketId, queueNumber, status: 'WAITING' });
      expect(await readHistory()).toEqual(['BOOKED', 'CHECKED_IN']);

      const called = await admin
        .post('/api/admin/queue/call-next')
        .send({ serviceId, ticketId })
        .expect(200);
      expect(called.body.ticket).toMatchObject({
        ticket_id: ticketId,
        queue_number: queueNumber,
        status: 'CALLED',
      });
      expect(await patientTicket()).toMatchObject({ ticketId, queueNumber, status: 'CALLED' });
      expect(await readHistory()).toEqual(['BOOKED', 'CHECKED_IN']);
      const deletion = { password: PASSWORD, confirmation: 'DELETE' };
      await patient.delete('/api/patients/me').send(deletion).expect(409);
      expect(await patientTicket()).toMatchObject({ ticketId, queueNumber, status: 'CALLED' });

      const complete = await admin.post(`/api/admin/queue/${ticketId}/complete`).expect(200);
      expect(complete.body.ticket).toMatchObject({
        ticket_id: ticketId,
        queue_number: queueNumber,
        status: 'COMPLETED',
      });
      expect(await patientTicket()).toMatchObject({ ticketId, queueNumber, status: 'COMPLETED' });
      expect(await readHistory()).toEqual(['BOOKED', 'CHECKED_IN', 'COMPLETED']);

      const notification = await createNotification({
        userId: patientId,
        type: 'appointment.booked',
        message: `Synthetic privacy fixture ${randomUUID()}`,
        eventKey: `test-rehearsal-${randomUUID()}`,
      });
      const inbox = await patient.get('/api/notifications').expect(200);
      expect(inbox.body.notifications).toContainEqual(
        expect.objectContaining({ id: notification.id }),
      );
      await otherPatient.patch(`/api/notifications/${notification.id}/read`).expect(404);
      await patient.delete('/api/patients/me').send(deletion).expect(200);
      for (const path of [historyPath, '/api/patients/me', '/api/queue/me', '/api/notifications']) {
        await request(app).get(path).set('Cookie', originalCookie).expect(401);
      }

      const {
        rows: [historical],
      } = await pool.query(
        `SELECT u.full_name, u.email, u.phone, u.deleted_at, a.status
         FROM appointments a JOIN users u ON u.user_id = a.user_id WHERE a.appointment_id = $1`,
        [appointmentId],
      );
      expect(historical).toMatchObject({
        full_name: 'Deleted patient',
        email: null,
        phone: null,
        status: 'COMPLETED',
      });
      expect(historical.deleted_at).not.toBeNull();
      expect((await ticketForAppointment()).rows).toEqual([
        { ...reserved[0], status: 'COMPLETED' },
      ]);
      const events = await pool.query(
        'SELECT event_type FROM appointment_events WHERE appointment_id = $1 ORDER BY event_id',
        [appointmentId],
      );
      expect(events.rows.map((event) => event.event_type)).toEqual([
        'BOOKED',
        'CHECKED_IN',
        'COMPLETED',
      ]);
      const otherInbox = await otherPatient.get('/api/notifications').expect(200);
      expect(otherInbox.body.notifications).toEqual([]);
      // API access is revoked, but stored free-text retention remains a privacy decision.
      const retained = await pool.query(
        'SELECT message FROM notifications WHERE notification_id = $1',
        [notification.id],
      );
      expect(retained.rows).toEqual([{ message: notification.message }]);
    } finally {
      await removeFixture(fixture);
    }
  },
);
