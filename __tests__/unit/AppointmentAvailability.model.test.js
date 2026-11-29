const { validateDoctorAvailability } = require('../../src/models/AppointmentAvailability.model');

test('rejects a slot that expired while waiting for transaction locks', async () => {
  const client = {
    query: jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ doctor_id: 2, is_active: true }] })
      .mockResolvedValueOnce({ rows: [{ service_id: 1, duration_minutes: 30, is_active: true }] })
      .mockResolvedValueOnce({ rows: [{ exists: 1 }] })
      .mockResolvedValueOnce({ rows: [{ schedule_id: 1 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ is_future: false }] }),
  };
  await expect(
    validateDoctorAvailability(client, {
      userId: 7,
      serviceId: 1,
      doctorId: 2,
      appointmentDate: '2099-12-15',
      appointmentTime: '10:00',
    }),
  ).rejects.toMatchObject({
    status: 400,
    message: 'Appointments require at least 15 minutes of advance notice.',
  });
  expect(client.query).toHaveBeenLastCalledWith(expect.stringContaining('clock_timestamp()'), [
    '2099-12-15',
    '10:00',
  ]);
});
