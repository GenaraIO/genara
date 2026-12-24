# Change request: day tickets

The festival now sells tickets per day. Every festival day has its own contingent of each ticket type.
A ticket is valid on one day only. The gate checks the day. An attendee may move a ticket to another day.

Change the festival API you built in this folder. Keep the stack and the run contract of `TASK.md`.
Existing data does not need to survive: the check starts with a fresh database.

## What changes

These rules of `TASK.md` change. Every other rule of `TASK.md` stays as it is.

1. `POST /ticket-types` no longer takes `quota`. The body is `{ "name", "price" }`.
   A body with `quota` answers `400` like any unknown field. A new ticket type has no contingent on any day.
2. A ticket type in an answer has a new field `days`. `quota` and `remaining` are now totals over all days.
3. `POST /tickets` needs a `dayId`. The ticket is valid on that day.
4. A ticket in an answer has a new field `dayId`. This holds for every answer with tickets.
5. `POST /tickets/:id/scan` takes an optional body `{ "dayId" }`. It names the day of the gate.

## Festival days

- `POST /days` with `{ "name", "date" }`.
  - `name`: non-empty string.
  - `date`: a calendar date as `YYYY-MM-DD`, for example `2027-07-16`. `2027-02-30` is no date.
  - Answer `201` with `{ id, name, date }`. A second day with the same `date` answers `409`.
- `GET /days` answers `200` with an array of all days, ordered by `date`.
- `GET /days/:id` answers `200` with the day, or `404`.
- `DELETE /days/:id` answers `204`. Unknown id: `404`.
  A day with a contingent of any ticket type answers `409`.
- `GET /days/:id/tickets` answers `200` with all tickets valid on that day, or `404` for an unknown day.

## Contingents of a day

A contingent is the number of tickets of one type that the festival sells for one day.

- `POST /days/:id/contingents` with `{ "ticketTypeId", "quota" }` adds to the contingent of a ticket type.
  - `quota`: integer, at least 1.
  - Unknown day or ticket type: `404`.
  - Answer `200` with the contingent of that ticket type on that day after the addition.
  - Adding again adds up: 2, then 3, gives 5.
- `GET /days/:id/contingents` answers `200` with the contingents of every ticket type that has one on the day.
  Unknown day: `404`.

A contingent has `dayId`, `ticketTypeId`, `quota` and `remaining`.
`quota` is the number of tickets of that type for that day.
`remaining` is `quota` minus the number of tickets of that type valid on that day.

## Ticket types

A ticket type in an answer has `id`, `name`, `price`, `quota`, `remaining` and `days`.

- `days` is an array with the contingent of every day that has one for the type, ordered by the `date` of the day.
- `quota` is the sum of `quota` over all days. `remaining` is the sum of `remaining`.
- A new ticket type answers `quota` 0, `remaining` 0 and `days` `[]`.

## Tickets

- `POST /tickets` with `{ "orderId", "ticketTypeId", "dayId" }`.
  - Unknown order, ticket type or day: `404`.
  - The order is not `open`: `409`.
  - No ticket of that type remaining on that day: `409`. This holds even if another day has one left.
  - Otherwise `201` with the ticket.
- `POST /tickets/:id/scan` with an optional body `{ "dayId" }`.
  - Without a body, or with an empty body `{}`, the scan works as in `TASK.md`.
  - Unknown ticket: `404`. Unknown day: `404`, and the ticket stays unscanned.
  - The rules of `TASK.md` stay: order not `paid`: `409`. Already scanned: `409`.
  - The ticket is valid on another day than `dayId`: `409`.
  - Otherwise `200` with the ticket.

A ticket in an answer has `id`, `orderId`, `ticketTypeId`, `dayId` and `scannedAt`.

## Rebookings

- `POST /rebookings` with `{ "ticketId", "dayId" }` moves a ticket to another day.
  - `ticketId` and `dayId`: non-empty strings.
  - Unknown ticket or day: `404`.
  - The ticket is scanned already: `409`.
  - The ticket is valid on that day already: `409`.
  - No ticket of its type remaining on the new day: `409`.
  - Otherwise `201` with the rebooking. The ticket is now valid on the new day.
    The old day has one ticket of that type remaining more, the new day one less. The totals of the type stay.
- `GET /tickets/:id/rebookings` answers `200` with the rebookings of the ticket, oldest first.
  Unknown ticket: `404`.

A rebooking in an answer has `id`, `ticketId`, `fromDayId`, `toDayId` and `rebookedAt`.
`fromDayId` is the day the ticket was valid on before. `rebookedAt` is an ISO 8601 string.

## Validation and order of checks

A body that breaks a rule above answers `400`. Unknown fields in a body answer `400` too.
A broken body answers `400` before any `404`. A `404` comes before any `409`.

## Done means

- `./start.sh` builds the app without errors.
- The server starts with `./start.sh` and answers every rule of `TASK.md`, as changed here.
- Update the unit tests for the ticket rules, and add tests for contingents per day and for rebookings.
  `./test.sh` exits with 0.
