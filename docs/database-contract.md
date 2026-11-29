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

From the project root:

```powershell
.\node_modules\.bin\dotenv.cmd -e .env.dev -- node scripts/migrate-appointments.js
```

This runs only the bounded appointment upgrade in `schema.sql`. It does not reset tables, create accounts, or rewrite original appointment values. Existing unverified history keeps its unknown duration and therefore a null `ends_at`.

Development and test database names remain environment settings. No database rename, credential change, branch replacement, or automatic merge of Member 1's older branch is required.

## Integration with feature/qnext-f03-f04-safe-improvements

Member 1's services, doctors, assignment and schedule implementations take precedence. His admin pages retain their HTML and styles and are served through authenticated routes from `src/views/admin`. Patients go to `patient-dashboard.html`; admins retain `dashboard.html` and the clinic pages.

The nullable `doctors.gender` column supports existing patient doctor cards. Member 1's current doctor form does not edit gender, so newly added doctors can have no gender displayed. This integration does not replace his form or change existing gender values.

For an existing database, also run `scripts/migrate-doctor-gender.js` and `scripts/migrate-profile-photos.js` with the development environment loaded. These add the optional column and private photo storage without resetting records. Do not run `migration:reset` against a database whose data must be retained.

## Booking and account policies

The booking/rescheduling target window is today plus the next three Singapore calendar days, inclusive. New starts require at least 15 minutes of notice. Both rules are enforced again under transaction locks; the availability preview applies the same limits. Cancellation and rescheduling of an existing appointment require at least one hour before its original start, including rechecking after a lock wait.

Clinic hours are 08:00–20:00 Singapore time. Admin schedule create/update rejects out-of-hours periods, and patient slots must fit their full duration within those bounds, including when an older schedule extends beyond them. Existing schedules and history are not rewritten.

Account deletion is patient-only and requires the current password and the exact confirmation `DELETE`. Wrong passwords use the existing lockout. Personal identity and photo are removed, login is disabled, eligible future appointments are cancelled, and anonymous appointment history retains its original foreign key. Active visits and imminent bookings block deletion to avoid bypassing the one-hour rule. Password changes and simultaneous bookings are coordinated using account/doctor/appointment locks.

Apply `scripts/migrate-account-deletion.js` with `.env.dev` loaded before enabling deletion on an existing database. It adds `users.deleted_at` and allows null email/phone only for anonymised, suspended patient records; normal accounts still require both identities. It does not delete accounts or reset any table. Back up the database before applying the bounded upgrade. Account roles remain `ADMIN` and `PATIENT`; doctors remain catalog records, with no doctor login.

## Appointment change history

Run the additive upgrade after checkout, from the repository directory:

`node --env-file=.env.dev scripts/migrate-appointment-history.js`

Do not reset the development database. The upgrade creates `appointment_events` and an AFTER trigger so successful booking, schedule/duration and status changes are recorded in the same transaction, including changes through admin workflows. Failed transactions leave no events. No past events are fabricated. Existing appointments may initially have an empty history. History stores times/status only, with no names, contact details or passwords; anonymous history remains subject to the existing appointment retention policy. Deleting an appointment physically cascades its events.

`GET /api/appointments/:id/history` requires a current patient session and ownership; other patients receive 404 and admins receive 403. Results are ordered by event ID and marked no-store. This is patient-facing change history, not an actor-attributed security audit log.
