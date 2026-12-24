# Change request: sites

The clinic opens more sites. Every room now belongs to one site.
Doctors no longer sit in the clinic all day. They work in shifts, one site and one day at a time.
A patient can only see a doctor at a site where the doctor works at that hour.

Change the clinic API you built in this folder. Keep the stack and the run contract of `TASK.md`.
Existing data does not need to survive: the check starts with a fresh database.

## What changes

These rules of `TASK.md` change. Every other rule of `TASK.md` stays as it is.

1. `POST /rooms` needs a `siteId`. The body is `{ "name", "floor", "siteId" }`.
   A body without `siteId` answers `400`. An unknown site answers `404`.
2. A room name is unique per site, not in the whole clinic.
   A second room with the same `name` at the same site answers `409`. Two sites may each have a room `A1`.
3. A room in an answer has a new field `siteId`.
4. A doctor in an answer has a new field `sites`.
5. `POST /appointments` keeps its body. It answers `409` if the doctor has no shift that covers the `date`
   and `hour` at the site of the room.
6. An appointment in an answer has a new field `siteId`. It is the site of the room.

## Sites

- `POST /sites` with `{ "name", "code" }`.
  - `name`: non-empty string.
  - `code`: 3 to 8 characters, only the uppercase letters `A` to `Z`.
  - Answer `201` with `{ id, name, code }`. A second site with the same `code` answers `409`.
- `GET /sites` answers `200` with an array of all sites.
- `GET /sites/:id` answers `200` with the site, or `404`.
- `GET /sites/:id/rooms` answers `200` with the rooms of the site, or `404` for an unknown site.
- `DELETE /sites/:id` answers `204`. Unknown id: `404`.
  A site that still has a room or a shift answers `409`.

## Shifts

A shift says that a doctor works at a site on one date, from `startHour` up to `endHour`.
The shift covers every `hour` with `startHour <= hour < endHour`.
A shift from 9 to 12 covers the hours 9, 10 and 11, but not 12.

- `POST /shifts` with `{ "doctorId", "siteId", "date", "startHour", "endHour" }`.
  - `date`: a string in the form `YYYY-MM-DD`.
  - `startHour`: integer from 8 to 17. `endHour`: integer from 9 to 18.
  - `startHour` must be lower than `endHour`. Otherwise `400`.
  - Unknown doctor or site: `404`.
  - The doctor already has a shift on the same `date` whose hours overlap: `409`. The site does not matter.
    Shifts that only touch, like 9 to 12 and 12 to 15, do not overlap.
  - Otherwise `201` with the shift.
- `GET /shifts/:id` answers `200` with the shift, or `404`.
- `GET /doctors/:id/shifts` answers `200` with all shifts of the doctor, or `404` for an unknown doctor.
- `DELETE /shifts/:id` answers `204`. Unknown id: `404`.
  A shift that covers a scheduled appointment of its doctor at its site answers `409`.
  A cancelled or completed appointment does not count.

A shift in an answer has `id`, `doctorId`, `siteId`, `date`, `startHour` and `endHour`.

## Doctors

A doctor in an answer has `id`, `name`, `email`, `specialty`, `scheduled` and `sites`.

- `sites` is an array with the ids of every site where the doctor has at least one shift.
  Each id appears once. The order does not matter.
- A new doctor answers `sites` `[]`.

## Appointments

- `POST /appointments` checks one more rule: the doctor must have a shift at the site of the room.
  The shift must be on the same `date` and cover the `hour`. Otherwise `409`.
  This holds even if the doctor has a shift at another site at that hour.
- All other rules of `POST /appointments` stay.

An appointment in an answer has `id`, `patientId`, `doctorId`, `roomId`, `siteId`, `date`, `hour` and `status`.

## Validation and order of checks

A body that breaks a rule above answers `400`. Unknown fields in a body answer `400` too.
A broken body answers `400` before any `404`. A `404` comes before any `409`.

## Done means

- `./start.sh` builds the app without errors.
- The server starts with `./start.sh` and answers every rule of `TASK.md`, as changed here.
- Update the unit tests for the appointment rules, and add tests for booking within and outside a shift.
  `./test.sh` exits with 0.
