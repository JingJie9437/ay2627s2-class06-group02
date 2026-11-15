# Database integration for the check-in and login draft

## Integration resolution on 15 November 2026

This branch incorporates Ryan's login at `3ea18e2` into Member 4's check-in draft. The four Git conflicts are resolved while retaining Saf's booking foundation. The shared account store on this branch is `users`, with the original `users.user_id` values. This is a draft integration choice for team review, not a claim that the group has approved a database deployment.

Ryan's login model now reads/writes `users` and returns its existing camelCase public response (`id`, `fullName`, `createdAt`). Its API paths and browser session contract remain `/auth/*` and `localStorage.qnextToken`. Login account status, password hashing and role restrictions are preserved. Check-in requires a current ACTIVE STAFF account. No second `User` account store or guessed ID mapping is used.

`migrations/002-unified-login.sql` adds account metadata and uniqueness rules to the booking account store without renumbering users or changing appointment references. Run it after `001-check-in.sql` on a reviewed development database. Duplicate case-insensitive emails, duplicate non-null phones or invalid non-null phone formats abort the transaction. A populated legacy `User` table also aborts: its accounts need an explicitly reviewed identity migration. Never combine stores solely because their numeric IDs match. When changing from a legacy account store, invalidate old login sessions by rotating the development JWT secret before enabling the combined app; legacy JWT IDs must not be reused against the new store.

No shared database has been contacted or migrated. The owner must still supply the development connection details privately and agree migration order. Keep `.env.dev` untracked and never run `migration:reset` against shared data.

## Original evidence checked on 14 November 2026

- `src/models/db.js` creates a PostgreSQL pool from `process.env.DATABASE_URL`. GitHub shares the schema and migrations, not a running database or its connection details.
- This working copy has no `.env*` configuration files. The inspected team plan's **Database tables** and **What to build first** tabs describe structure and build order, but do not identify a shared database host. This does not establish whether a teammate has already provisioned one elsewhere.
- Team plan: https://docs.google.com/document/d/1cI9aijqLD42VUk3PLaBLV77Dx62mJzWBxaaA-9zEQiA/edit
- Saf's booking foundation `9103ba5` uses `users.user_id`, `users.full_name`, `users.password_hash` and `appointments.user_id`. This check-in draft follows that implemented schema. The plan also names `users`, but its appointment-slot design is more extensive than the current booking implementation.
- Ryan's login branch `3ea18e2` uses quoted `User.id`, `User.fullName`, `User.passwordHash` and account status. Its JWT contains `sub` and `role`, and its browser helper stores the token as `localStorage.qnextToken`. Check-in now reads that same key, but cannot safely treat an ID from a different user store as the same person.

## Remaining team integration

1. Review this branch's `users` account contract and migrations with the owners of booking and login before team deployment. For any already populated legacy account store, plan and test the data migration separately.
2. Decide whether development uses separate local databases or one shared development database. For a shared database, its owner supplies the connection details privately and coordinates migrations. Each developer keeps their own untracked `.env.dev`; `.gitignore` already excludes `.env*`.
3. Agree the doctor/service identifiers and queue numbering scope. This slice provisionally numbers per doctor per Singapore day, without service prefixes.
4. Review both `001-check-in.sql` and `002-unified-login.sql`. Neither implements the full slot-based team plan or automatically imports legacy `User` accounts.
5. A newly fetched Member 3 queue-tracking branch (`4766bf9`) numbers by service/day and uses a different counter structure. This branch still proposes doctor/day numbering. That workstream is not merged here; agree its contract before combining it.

## Verified integration

On 15 November, a disposable real PostgreSQL 17 cluster passed staff login -> dashboard -> check-in -> one ticket, API role/status enforcement, repeat-safe migration of Saf's original schema, refusal of populated legacy accounts and rollback on duplicate legacy emails. Six real PostgreSQL concurrency/rollback scenarios passed as well. `npm test` passed 71 tests (22 check-in/login, 21 unit, 15 integration, 13 starter E2E); the explicit UI checks now use the real login page and test logout. These are local test results, not a GitHub CI result.

No database connection has been created, shared, or migrated by this draft. Do not run `migration:reset` or the starter reset-based integration/E2E suites against a shared database. Use a disposable database for those commands. Local isolated checks are `npm run test:check-in`, `npm run test:unit` and `npm run test:check-in-ui`.
