// For legacy bookings without a duration snapshot, protect their Singapore date.
const activeAppointmentCondition = `(
  status = 'CHECKED_IN'
  OR (
    status = 'BOOKED'
    AND COALESCE(
      appointment_date + appointment_time
        + (to_jsonb(appointments)->>'duration_minutes')::integer * INTERVAL '1 minute',
      (appointment_date + 1)::timestamp
    ) > (statement_timestamp() AT TIME ZONE 'Asia/Singapore')
  )
)`;

module.exports = { activeAppointmentCondition };
