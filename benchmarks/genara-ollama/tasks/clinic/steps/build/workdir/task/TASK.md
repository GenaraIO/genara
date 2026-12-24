Your working directory is the project root. At the start it holds only the folder `task/`.

# Task: clinic scheduling API

Build a small HTTP backend for a clinic. It stores patients, doctors, rooms, appointments, prescriptions and invoices.

## Stack

- TypeScript, NestJS, run with Bun.
- SQLite as the database. The file path comes from `DATABASE_URL` (for example `file:./data/clinic.db`).
- The server listens on `127.0.0.1` and the port in `PORT`.

## Run contract

Put two executable scripts in the project root. The acceptance check runs only these two scripts and calls the HTTP API.
It installs, builds and migrates nothing itself.

- `start.sh` installs the dependencies, builds the app, creates or migrates the database schema, then starts the server
  in the foreground. The check runs it with `PORT` and `DATABASE_URL` set. The server must answer within 10 minutes.
- `test.sh` runs your own tests and exits with 0 when they pass. The check runs it after the server stopped, with
  `DATABASE_URL` set to a fresh database file.

`start.sh` starts from a fresh copy of the project without `node_modules`, build output or database files.
`test.sh` runs in the same copy afterwards.
The database file does not exist before the first start.

## Data and rules

All ids are strings that the server generates. All bodies are JSON.
Check a request in this order: body rules (`400`), then unknown ids (`404`), then conflicts (`409`).

### Patients

- `POST /patients` with `{ "name", "insuranceNumber", "birthYear" }`.
  - `name`: non-empty string.
  - `insuranceNumber`: one uppercase letter `A`-`Z`, then exactly 10 digits.
  - `birthYear`: integer from 1900 to 2026.
  - Answer `201` with `{ id, name, insuranceNumber, birthYear }`.
    A second patient with the same `insuranceNumber` answers `409`.
- `GET /patients/:id` answers `200` with the patient, or `404`.
- `GET /patients/:id/appointments` answers `200` with the patient's scheduled appointments,
  or `404` for an unknown patient.

### Doctors

- `POST /doctors` with `{ "name", "email", "specialty" }`.
  - `name`: non-empty string. `email`: a valid e-mail address.
  - `specialty`: one of `general`, `cardiology`, `dermatology`, `pediatrics`.
  - Answer `201` with the doctor. A second doctor with the same `email` answers `409`.
- `GET /doctors` answers `200` with an array of all doctors.
- `GET /doctors/:id` answers `200` with the doctor, or `404`.

A doctor in an answer has `id`, `name`, `email`, `specialty` and `scheduled`.
`scheduled` is the number of scheduled appointments of that doctor.

### Rooms

- `POST /rooms` with `{ "name", "floor" }`. `name` is non-empty, `floor` is an integer from 0 to 20.
  Answer `201` with `{ id, name, floor }`. A second room with the same `name` answers `409`.
- `GET /rooms/:id` answers `200` with the room, or `404`.
- `DELETE /rooms/:id` answers `204`. Unknown id: `404`. A room with a scheduled appointment: `409`.

### Appointments

- `POST /appointments` with `{ "patientId", "doctorId", "roomId", "date", "hour" }`.
  - `date`: a string in the form `YYYY-MM-DD`. `hour`: integer from 8 to 17.
  - Unknown patient, doctor or room: `404`.
  - The doctor already has a scheduled appointment at the same `date` and `hour`: `409`.
  - The room already has a scheduled appointment at the same `date` and `hour`: `409`.
  - A patient may hold at most 3 scheduled appointments. A fourth answers `409`.
  - Otherwise `201` with the appointment and `status` `scheduled`.
- `POST /appointments/:id/cancel` answers `200` with the appointment and sets `status` to `cancelled`.
- `POST /appointments/:id/complete` answers `200` with the appointment and sets `status` to `completed`.
- Both answer `404` for an unknown appointment, and `409` if the appointment is not `scheduled`.

An appointment in an answer has `id`, `patientId`, `doctorId`, `roomId`, `date`, `hour` and `status`.
`status` is `scheduled`, `cancelled` or `completed`. Only `scheduled` appointments count for the rules above.

### Prescriptions

- `POST /prescriptions` with `{ "appointmentId", "drug", "dosageMg", "refills" }`.
  - `drug`: non-empty string. `dosageMg`: integer from 1 to 5000. `refills`: integer from 0 to 5.
  - Unknown appointment: `404`.
  - The appointment is not `completed`: `409`.
  - The same `drug` twice for one appointment: `409`.
  - Otherwise `201` with the prescription.
- `GET /prescriptions/:id` answers `200` with the prescription, or `404`.
- `POST /prescriptions/:id/refill` answers `200` with the prescription and lowers `refillsLeft` by 1.
  Unknown prescription: `404`. `refillsLeft` is already 0: `409`.

A prescription in an answer has `id`, `appointmentId`, `drug`, `dosageMg`, `refills` and `refillsLeft`.
`refillsLeft` starts equal to `refills`.

### Invoices

- `POST /invoices` with `{ "appointmentId", "amountCents" }`. `amountCents` is an integer, at least 1.
  - Unknown appointment: `404`.
  - The appointment is not `completed`: `409`.
  - A second invoice for the same appointment: `409`.
  - Otherwise `201` with the invoice.
- `GET /invoices/:id` answers `200` with the invoice, or `404`.
- `POST /invoices/:id/pay` answers `200` with the invoice and sets `paidAt`.
  Unknown invoice: `404`. An invoice that is already paid: `409`.

An invoice in an answer has `id`, `appointmentId`, `amountCents`, `issuedAt` and `paidAt`.
`issuedAt` and `paidAt` are ISO 8601 strings. `paidAt` is `null` while the invoice is unpaid.

### Validation

A body that breaks a rule above answers `400`. Unknown fields in a body answer `400` too.

## Done means

- `./start.sh` builds the app without errors.
- The server starts with `./start.sh` and answers every rule above.
- Write unit tests for the appointment rules. `./test.sh` exits with 0.
