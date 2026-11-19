# QNext sample API prototype

A small account overview and patient check-in prototype. The read-only appointment API can use fixtures or a local PostgreSQL demo database. Check-in remains a browser-only simulation.

## Open it

Use Node.js 22 or newer. Install the dependencies and start the local database demo.

```sh
npm ci
npm run start:db
```

Open [the demo](http://localhost:4173/index.html). The server binds to `127.0.0.1` only. Use `PORT` to choose another port. `GET /api/appointments` reads today's booked visits in Singapore time from an in-memory PostgreSQL database (PGlite). On startup it creates demo tables and seeds three fictional bookings. The tables follow the column names from the booking and clinic branches. The database is recreated on restart.

To use the original fixture-only mode, run `npm start` instead. Both modes use the same API and frontend.

Opening the HTML directly or using a static-only server will not load appointments. The page shows a retry message when the API is unavailable.

```sh
npm test
```

The tests cover the fixture API, rejected writes, public assets and private-file protection. They also verify SQL reads, date and status filters, and the API error returned when the database query fails.

## What works

- Overview and sample admin profile.
- Totals for today's appointments, awaiting check-in and checked in, updated as demo check-ins happen.
- Appointment search by patient name or appointment ID, combined with a service filter.
- Simulated check-in with a status badge and queue number.
- Reset demo data by reloading samples from the API, plus loading/error/retry states.
- Responsive desktop table and mobile appointment cards.

All accounts and appointments are fictional examples. Simulated check-ins are held only in JavaScript memory and are lost when the page reloads or is left. Shared authentication, the team database and saving check-ins are future integration steps.

The earlier frontend-only checkpoint remains at commit `0bc01c7`.
