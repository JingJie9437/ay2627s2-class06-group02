# QNext sample API prototype

A small account overview and patient check-in prototype. Database mode reads fictional bookings and saves check-ins to a local PostgreSQL demo database.

## Open it

Use Node.js 22 or newer. Install the dependencies and start the local database demo.

```sh
npm ci
npm run start:db
```

Open [the demo](http://localhost:4173/index.html). The server binds to `127.0.0.1` only. Use `PORT` to choose another port. `GET /api/appointments` reads today's booked and checked-in visits in Singapore time from an in-memory PostgreSQL database (PGlite). On startup it creates demo tables and seeds three fictional bookings with pre-issued sample tickets. The tables follow the column names from the booking and clinic branches. The database is recreated on restart.

Reception uses **Approve ticket** to confirm arrival. In database mode, `POST /api/appointments/:id/check-in` checks for an existing ticket and marks the appointment checked in. Repeating approval keeps the same ticket number. Only approved visits enter the callable queue.

With `npm start`, the browser simulates approval of the same fixture tickets. The patient ticket generator and shared database are separate integration work.

Opening the HTML directly or using a static-only server will not load appointments. The page shows a retry message when the API is unavailable.

```sh
npm test
```

The tests cover the fixture API, public assets, SQL reads, and database check-in, including approval retries and independent room queues.

## What works

- Overview and sample admin profile.
- Totals for today's appointments, awaiting check-in and checked in, updated as demo check-ins happen.
- Appointment search by patient name or appointment ID, with doctor, service and check-in status filters.
- Check-in with a status badge and queue number.
- Responsive desktop table and mobile appointment cards.

All accounts and appointments are fictional examples. Shared authentication, the team database and showing saved tickets in the patient app are future integration steps.

The earlier frontend-only checkpoint remains at commit `0bc01c7`.
