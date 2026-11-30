# QNext shared database contract

Members 1 and 2 use the same PostgreSQL connection pool, configured by `DATABASE_URL`. Clinic names follow Member 1's checked-in schema. Database identifiers use `snake_case`; existing API payloads remain compatible with their respective callers.

| Data                      | Database names                                                                | API names                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Services                  | `services.service_id`, `name`, `description`, `duration_minutes`, `is_active` | Member 1 catalog and admin responses use these names directly.                               |
| Doctors                   | `doctors.doctor_id`, `name`, `specialisation`, `is_active`                    | Member 1 catalog and admin responses use these names directly.                               |
| Doctor/service assignment | `doctor_services.doctor_id`, `service_id`                                     | Admin assignment body: `service_id`. Patient doctor filter: `?serviceId=`.                   |
| Working periods           | `doctor_schedules.schedule_id`, `doctor_id`, `date`, `start_time`, `end_time` | Admin schedule bodies use `doctor_id`, `date`, `start_time`, `end_time`.                     |
| Appointment interval      | `appointments.starts_at`, `ends_at` (`TIMESTAMPTZ`)                           | Patient responses include `startsAt`, `endsAt`.                                              |
| Booked duration           | `appointments.duration_minutes`                                               | Patient response: `durationMinutes`. This is a snapshot, not the current catalog duration.   |
| Appointment identity      | `appointments.appointment_id`, `user_id`, `service_id`, `doctor_id`           | Patient response: `appointmentId`, `userId`, `serviceId`, `doctorId`.                        |
| Patient identity          | `users.user_id`                                                               | Always derived from the authenticated session. Do not introduce a second `patient_id` field. |

## Timestamp compatibility

Member 1's current clinic-management branch reads `appointment_date`, `appointment_time` and the stored duration for booking safeguards. The patient API also exposes `starts_at` and `ends_at`. Both forms work against one table.

`starts_at` and `ends_at` are stored generated columns. PostgreSQL derives them from `appointment_date`, `appointment_time`, and the booked `duration_minutes`, interpreting the input in `Asia/Singapore`. There is one underlying date/time input and no independently editable duplicate timestamp. Rescheduling automatically updates the shared timestamps.

The patient booking body remains `{ serviceId, doctorId, appointmentDate, appointmentTime }`. Rescheduling accepts `{ appointmentDate, appointmentTime }`. The compatibility columns are retained so existing clients and history continue to work. Do not insert or update generated timestamp columns directly.

`Appointment.columns.js` is the shared database-to-patient-API mapping. Patient history reads service and doctor names from Member 1's catalog. Unverified historical records retain their IDs without being assigned invented catalog names.

## Booking and clinic changes

- Booking and rescheduling acquire the patient lock before the doctor lock. All operations that require both a doctor and appointment lock acquire the doctor first.
- `BOOKED` and `CHECKED_IN` appointments reserve their stored interval. Service edits affect future bookings, without changing existing appointment durations.
- A doctor or service with upcoming/ongoing appointments or a checked-in patient cannot be deactivated.
- Working hours cannot be moved or reduced in a way that excludes an existing appointment. Expanding a working period is permitted.
- Member 1's schedule deletion checks the appointment date/time and stored duration, even if the catalog duration has changed. Unknown legacy durations are handled conservatively.
- IDs and minute counts are validated against PostgreSQL's positive `INTEGER` range before business queries run.

## Applying an existing-database upgrade

The queue rehearsal uses the service/day `queue_counters` and `queue_tickets` tables in the additive F05–F08 section of `schema.sql`. The bounded queue and notification sections follow the existing appointment schema. Rehearse them on a fresh verified database. The full schema file still contains the template reset and legacy upgrade sections.

- Booking reserves one ticket in the existing transaction. It becomes visible after reception approves the appointment on its Singapore date.
- Same-day moves preserve the number. A cross-date move of an unapproved reservation keeps the ticket ID and allocates a number for the new day in the same transaction. The previous number is not reused.
- Cancellation keeps the reservation for history. Queue displays, call-next and check-in filter by appointment status, so cancelled bookings cannot be served.
- Existing bookings without tickets keep their current booking and rescheduling behavior. Reception rejects check-in for these bookings pending a team decision on issuance or backfill.
- Notification inbox and preference endpoints are present. Booking and call-next event producers still require integration and verification.

From the project root:

```powershell
.\node_modules\.bin\dotenv.cmd -e .env.dev -- node scripts/migrate-appointments.js
```

This runs only the bounded appointment upgrade in `schema.sql`. It does not reset tables, create accounts, or rewrite original appointment values. Existing unverified history keeps its unknown duration and therefore a null `ends_at`.

Development and test database names remain environment settings. No database rename, credential change, branch replacement, or automatic merge of Member 1's older branch is required.

## Integration with feature/qnext-f03-f04-safe-improvements

Member 1's services, doctors, assignment and schedule implementations take precedence. His admin pages retain their HTML and styles and are served through authenticated routes from `src/views/admin`. Patients go to `patient-dashboard.html`; admins retain `dashboard.html` and the clinic pages.

The nullable `doctors.gender` column supports legacy doctor rows. The current admin form requires a gender for new doctors. Edits that omit gender preserve the saved value.

QNext supports two roles, `PATIENT` and `ADMIN`. Public registration creates patient accounts. Login and session validation require a supported role.

The bounded authentication upgrade preserves `users.date_of_birth`, `preferred_language`, `failed_login_count`, `locked_until`, and existing account values. It checks for unsupported roles before replacing the role constraint. If it finds a legacy `STAFF` account, another unsupported role, or a null role, it stops for review and leaves the accounts unchanged.

Before upgrading an existing database, verify the target and rehearse the bounded auth, doctor-gender, profile-photo and appointment migrations on an isolated copy. Check legacy references and any pre-existing timestamp columns. The appointment migration preserves stored durations and can backfill a missing duration from a matching service. Review those backfills before using them. Do not run `migration:reset` against a database whose data must be retained.

## Booking and account policies

The Safwan rehearsal exercises the proposed four-day Singapore window, at least 15 minutes of notice for a new start, and a one-hour cutoff before the original start for cancellation or rescheduling. The clinic schedule and availability limits are 08:00–20:00, and the whole visit must fit inside both the clinic hours and a working period. Team approval is pending. The tested queue checkpoint uses today and tomorrow, allows future starts and changes before the original start, and uses the doctor's working periods. Existing appointments and schedules are retained. An older schedule outside the proposed clinic hours may still appear in Admin, but its out-of-hours slots are unavailable.

Patient-only account deletion requires the current password and the exact confirmation `DELETE`. It anonymizes the account, revokes access by suspending it, removes its photo, and cancels eligible future bookings while retaining their tickets and appointment IDs. Active or imminent visits block deletion. Reception cannot check in an anonymized patient's historical booking. Completed visits and queue history retain their references. Notification and preference records stay linked to the anonymized user pending a team decision about retention and any personal details in notification text.

The bounded account update adds `users.deleted_at` and permits missing contact details only for anonymized, suspended patient accounts. The bounded history update adds `appointment_events` and its trigger. Review both scripts with an exact-target guard and a separate database plan before running either. The existing 13-table launcher and database remain tied to the tested queue checkpoint.

## Appointment change history

Appointment writes record booking, rescheduling and status changes in the same transaction. Reception check-in and completion change the appointment status and are recorded. Call-next changes only the queue ticket. Failed transactions leave no events, and existing appointments may have no events until they are changed. Physical appointment deletion cascades to its events. Events record dates, times and status without identifying an actor.

`GET /api/appointments/:id/history` requires a current patient session and ownership. Other patients receive 404 and admins receive 403. Results are ordered by event ID and marked no-store.
