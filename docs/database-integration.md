# Database integration for the check-in draft

## Evidence checked on 14 November 2026

- `src/models/db.js` creates a PostgreSQL pool from `process.env.DATABASE_URL`. GitHub shares the schema and migrations, not a running database or its connection details.
- This working copy has no `.env*` configuration files. The inspected team plan's **Database tables** and **What to build first** tabs describe structure and build order, but do not identify a shared database host. This does not establish whether a teammate has already provisioned one elsewhere.
- Team plan: https://docs.google.com/document/d/1cI9aijqLD42VUk3PLaBLV77Dx62mJzWBxaaA-9zEQiA/edit
- Saf's booking foundation `9103ba5` uses `users.user_id`, `users.full_name`, `users.password_hash` and `appointments.user_id`. This check-in draft follows that implemented schema. The plan also names `users`, but its appointment-slot design is more extensive than the current booking implementation.
- Ryan's login branch `3ea18e2` uses quoted `User.id`, `User.fullName`, `User.passwordHash` and account status. Its JWT contains `sub` and `role`, and its browser helper stores the token as `localStorage.qnextToken`. Check-in now reads that same key, but cannot safely treat an ID from a different user store as the same person.

## Decisions before combining the branches

1. Agree one canonical user table and preserve account IDs and login account-status rules when migrating. Do not create duplicate account stores or match people solely by coincident numeric IDs.
2. Decide whether development uses separate local databases or one shared development database. For a shared database, its owner supplies the connection details privately and coordinates migrations. Each developer keeps their own untracked `.env.dev`; `.gitignore` already excludes `.env*`.
3. Agree the doctor/service identifiers and queue numbering scope. This slice provisionally numbers per doctor per Singapore day, without service prefixes.
4. Review `migrations/001-check-in.sql` against the agreed Member 2 database before applying it. It adds queue tables, CHECKED_IN and slot protection. It does not reconcile Ryan's user schema or implement the full slot-based team plan.
5. Test staff login -> today's booking -> check-in -> one WAITING ticket in a disposable, team-compatible PostgreSQL database. Verify multi-connection contention there too; the isolated PGlite tests have one connection.

No database connection has been created, shared, or migrated by this draft. Do not run `migration:reset` or the starter reset-based integration/E2E suites against a shared database. Use a disposable database for those commands. Local isolated checks are `npm run test:check-in`, `npm run test:unit` and `npm run test:check-in-ui`.
