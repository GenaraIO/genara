# Change request 2: due dates

Change the library API in this folder. Every rule of `TASK.md` and of the change requests before this one stays, unless this
file changes it. Keep the stack and the run contract of `TASK.md`. Existing data does not need to survive.

## What changes

A loan has to come back in time, and may be renewed.

- A loan in an answer has the new fields `dueAt` and `renewals`.
  - `dueAt` is an ISO 8601 string: `loanedAt` plus exactly 14 days, for a student plus exactly 28 days.
  - `renewals` is the number of renewals, `0` for a new loan.
- `POST /loans/:id/renew` takes no body. It answers `200` with the loan. `dueAt` moves by 14 days, for a student by 28 days, counted from the
  old `dueAt`. `renewals` goes up by 1.
  - Unknown loan: `404`. A loan that is already returned: `409`. A loan with 2 renewals: `409`.
- `GET /members/:id/loans` now answers the active loans sorted by `dueAt`, the earliest first.

## Done means

- `./start.sh` builds the app without errors, and the server answers every rule, the old ones too.
- Your own tests cover the change. `./test.sh` exits with 0.
