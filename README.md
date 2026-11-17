# QNext sample API prototype

A small account overview and patient check-in prototype. The appointment list now loads fictional samples from a read-only Node.js API. Check-in remains a browser-only simulation; there is no database or authentication yet.

## Open it

Use Node.js 22 or newer. No packages need to be installed.

```sh
npm start
```

Open [the demo](http://localhost:4173/index.html). The server binds to `127.0.0.1` only. Use `PORT` to choose another port. The API is `GET /api/appointments`; data comes from `data/sample-appointments.cjs`.

Opening the HTML directly or using a static-only server will not load appointments. The page shows a retry message when the API is unavailable.

```sh
npm test
```

The tests check the sample API, rejected writes, public assets and private-file protection. The server uses Node's built-in modules only.

## What works

- Overview and sample admin profile.
- Appointment search by patient name or appointment ID, combined with a service filter.
- Simulated check-in with a status badge and queue number.
- Reset demo data by reloading samples from the API, plus loading/error/retry states.
- Responsive desktop table and mobile appointment cards.

All accounts and appointments are fictional examples. Simulated check-ins are held only in JavaScript memory and are lost when the page reloads or is left. They are never sent to the server. This prototype does not authenticate users, save appointments, connect to a database or issue real queue tickets. Keep it as a local demo until shared authentication and database integration are implemented.

The earlier frontend-only checkpoint remains at commit `0bc01c7`.
