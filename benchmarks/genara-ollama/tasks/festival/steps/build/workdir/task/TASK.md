Your working directory is the project root. At the start it holds only the folder `task/`.

# Task: festival API

Build an HTTP backend for a music festival. It stores venues, stages, artists, performances, attendees,
ticket types, orders, tickets, vouchers, volunteers, shifts and reviews.

## Stack

- TypeScript, NestJS, run with Bun.
- SQLite as the database. The file path comes from `DATABASE_URL` (for example `file:./data/festival.db`).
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

### Venues

- `POST /venues` with `{ "name", "city", "capacity" }`.
  - `name` and `city`: non-empty strings.
  - `capacity`: integer, at least 1.
  - Answer `201` with the venue. A second venue with the same `name` answers `409`.
- `GET /venues/:id` answers `200` with the venue, or `404`.
- `DELETE /venues/:id` answers `204`. Unknown id: `404`. A venue that still has a stage: `409`.

A venue in an answer has `id`, `name`, `city`, `capacity` and `freeCapacity`.
`freeCapacity` is `capacity` minus the sum of the capacities of its stages.

### Stages

- `POST /stages` with `{ "venueId", "name", "capacity" }`.
  - `venueId` and `name`: non-empty strings. `capacity`: integer, at least 1.
  - Unknown venue: `404`.
  - `capacity` greater than the `freeCapacity` of the venue: `409`.
  - A second stage with the same `name` in the same venue: `409`. Other venues may reuse the name.
  - Otherwise `201` with the stage.
- `GET /stages/:id` answers `200` with the stage, or `404`.
- `DELETE /stages/:id` answers `204`. Unknown id: `404`. A stage with a scheduled performance: `409`.

A stage in an answer has `id`, `venueId`, `name` and `capacity`.

### Artists

- `POST /artists` with `{ "name", "genre" }`.
  - `name`: non-empty string.
  - `genre`: one of `rock`, `pop`, `jazz`, `electronic`, `folk`.
  - Answer `201` with `{ id, name, genre }`. A second artist with the same `name` answers `409`.
- `GET /artists` answers `200` with an array of all artists.
- `GET /artists/:id` answers `200` with the artist, or `404`.

### Performances

- `POST /performances` with `{ "stageId", "artistId", "day", "slot" }`.
  - `stageId` and `artistId`: non-empty strings.
  - `day`: integer from 1 to 3. `slot`: integer from 1 to 8.
  - Unknown stage or artist: `404`.
  - A scheduled performance on the same stage, day and slot exists already: `409`.
  - Otherwise `201` with the performance.
- `GET /performances/:id` answers `200` with the performance, or `404`.
- `POST /performances/:id/cancel` answers `200` with the performance and sets `status` to `cancelled`.
  Unknown performance: `404`. A performance that is already cancelled: `409`.

A performance in an answer has `id`, `stageId`, `artistId`, `day`, `slot`, `status` and `rating`.
`status` is `scheduled` or `cancelled`. A new performance is `scheduled`.
`rating` is the average `rating` of its reviews, or `null` without reviews.
A cancelled performance does not hold its slot.

### Attendees

- `POST /attendees` with `{ "name", "email", "age" }`.
  - `name`: non-empty string. `email`: a valid e-mail address.
  - `age`: integer from 0 to 120.
  - Answer `201` with `{ id, name, email, age }`. A second attendee with the same `email` answers `409`.
- `GET /attendees/:id` answers `200` with the attendee, or `404`.
- `GET /attendees/:id/tickets` answers `200` with all tickets in the attendee's orders, or `404` for an
  unknown attendee.

### Ticket types

- `POST /ticket-types` with `{ "name", "price", "quota" }`.
  - `name`: non-empty string.
  - `price`: integer in cents, at least 0.
  - `quota`: integer, at least 1.
  - Answer `201` with the ticket type. A second ticket type with the same `name` answers `409`.
- `GET /ticket-types` answers `200` with an array of all ticket types.
- `GET /ticket-types/:id` answers `200` with the ticket type, or `404`.

A ticket type in an answer has `id`, `name`, `price`, `quota` and `remaining`.
`remaining` is `quota` minus the number of tickets of that type.

### Orders

- `POST /orders` with `{ "attendeeId" }`. `attendeeId`: non-empty string.
  Unknown attendee: `404`. Otherwise `201` with the order.
- `GET /orders/:id` answers `200` with the order, or `404`.
- `POST /orders/:id/pay` answers `200` with the order and sets `status` to `paid`.
  Unknown order: `404`. An order without tickets: `409`. An order that is already paid: `409`.

An order in an answer has `id`, `attendeeId`, `status`, `voucherId` and `total`.
`status` is `open` or `paid`. A new order is `open`, its `voucherId` is `null`.
`total` is the sum of the `price` of its tickets, in cents. With a voucher, `total` is
`floor(sum * (100 - percent) / 100)`.

### Tickets

- `POST /tickets` with `{ "orderId", "ticketTypeId" }` adds a ticket to an order.
  - `orderId` and `ticketTypeId`: non-empty strings.
  - Unknown order or ticket type: `404`.
  - The order is not `open`: `409`.
  - No ticket of that type remaining: `409`.
  - Otherwise `201` with the ticket.
- `GET /tickets/:id` answers `200` with the ticket, or `404`.
- `POST /tickets/:id/scan` answers `200` with the ticket and sets `scannedAt`.
  Unknown ticket: `404`. The order of the ticket is not `paid`: `409`. A ticket that is already scanned: `409`.

A ticket in an answer has `id`, `orderId`, `ticketTypeId` and `scannedAt`.
`scannedAt` is an ISO 8601 string, or `null` while the ticket is not scanned.

### Vouchers

- `POST /vouchers` with `{ "code", "percent", "maxUses" }`.
  - `code`: 4 to 12 characters, only `A` to `Z` and `0` to `9`.
  - `percent`: integer from 1 to 100.
  - `maxUses`: integer, at least 1.
  - Answer `201` with the voucher. A second voucher with the same `code` answers `409`.
- `GET /vouchers/:id` answers `200` with the voucher, or `404`.
- `POST /vouchers/:id/redeem` with `{ "orderId" }` puts the voucher on the order.
  - `orderId`: non-empty string.
  - Unknown voucher or order: `404`.
  - No uses left: `409`. The order has a voucher already: `409`.
  - Otherwise `200` with the order, its `voucherId` set and its `total` reduced.

A voucher in an answer has `id`, `code`, `percent`, `maxUses` and `remainingUses`.
`remainingUses` is `maxUses` minus the number of orders that carry the voucher.

### Volunteers

- `POST /volunteers` with `{ "name", "email" }`. `name` is non-empty, `email` is a valid e-mail address.
  Answer `201` with `{ id, name, email }`. A second volunteer with the same `email` answers `409`.
- `GET /volunteers/:id` answers `200` with the volunteer, or `404`.
- `GET /volunteers/:id/shifts` answers `200` with the shifts the volunteer is assigned to, or `404` for an
  unknown volunteer.

### Shifts

- `POST /shifts` with `{ "stageId", "day", "needed" }`.
  - `stageId`: non-empty string. `day`: integer from 1 to 3. `needed`: integer from 1 to 20.
  - Unknown stage: `404`. Otherwise `201` with the shift.
- `GET /shifts/:id` answers `200` with the shift, or `404`.
- `POST /shifts/:id/assign` with `{ "volunteerId" }` assigns a volunteer to the shift.
  - `volunteerId`: non-empty string.
  - Unknown shift or volunteer: `404`.
  - The volunteer is on this shift already: `409`. No place open: `409`.
  - Otherwise `200` with the shift.

A shift in an answer has `id`, `stageId`, `day`, `needed` and `open`.
`open` is `needed` minus the number of volunteers assigned to the shift.

### Reviews

- `POST /reviews` with `{ "performanceId", "attendeeId", "rating", "comment" }`.
  - `performanceId` and `attendeeId`: non-empty strings.
  - `rating`: integer from 1 to 5. `comment`: string of at most 280 characters.
  - Unknown performance or attendee: `404`.
  - The performance is cancelled: `409`.
  - The attendee reviewed this performance already: `409`.
  - Otherwise `201` with `{ id, performanceId, attendeeId, rating, comment }`.
- `GET /reviews/:id` answers `200` with the review, or `404`.
- `DELETE /reviews/:id` answers `204`, or `404` for an unknown review.

### Validation

A body that breaks a rule above answers `400`. Unknown fields in a body answer `400` too.

## Done means

- `./start.sh` builds the app without errors.
- The server starts with `./start.sh` and answers every rule above.
- Write unit tests for the order, ticket and voucher rules. `./test.sh` exits with 0.
