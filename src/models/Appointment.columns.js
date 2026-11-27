'use strict';

// One database-to-API mapping shared by all patient appointment operations.
// Member 1 reads starts_at/ends_at; the existing patient API keeps camelCase.
module.exports = `
  appointments.appointment_id AS "appointmentId",
  appointments.user_id AS "userId",
  appointments.service_id AS "serviceId",
  appointments.doctor_id AS "doctorId",
  (appointments.starts_at AT TIME ZONE 'Asia/Singapore')::date::text AS "appointmentDate",
  (appointments.starts_at AT TIME ZONE 'Asia/Singapore')::time::text AS "appointmentTime",
  appointments.starts_at AS "startsAt",
  appointments.ends_at AS "endsAt",
  appointments.duration_minutes AS "durationMinutes",
  appointments.legacy_catalog_unverified AS "legacyCatalogUnverified",
  appointments.status,
  appointments.created_at AS "createdAt"
`;
