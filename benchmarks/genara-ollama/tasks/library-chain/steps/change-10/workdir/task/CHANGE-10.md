# Change request 10: kinds of members as data

Change the library API in this folder. Every rule of `TASK.md` and of the change requests before this one stays, unless this
file changes it. Keep the stack and the run contract of `TASK.md`. Existing data does not need to survive.

## What changes

The library wants to manage the kinds of members itself. The numbers of the first two change requests become data.

- `POST /member-kinds` with `{ "name", "maxLoans", "loanDays" }` answers `201` with `{ id, name, maxLoans, loanDays }`.
  - `name`: 2 to 20 characters, `a` to `z` and `-`. `maxLoans`: integer from 1 to 50. `loanDays`: integer from 1 to 365.
  - A second kind with the same name: `409`.
- `standard` (3 loans, 14 days) and `student` (5 loans, 28 days) exist from the first start on.
- `GET /member-kinds` answers `200` with an array of all kinds.
- `PATCH /member-kinds/:id` with `maxLoans`, `loanDays` or both answers `200` with the kind. `{}` answers `400`, an unknown id `404`. The new numbers hold for every loan and
  renewal from then on. `dueAt` of loans that exist does not change.
- `DELETE /member-kinds/:id` answers `204`. Unknown id: `404`. A kind that a member has: `409`. `standard` can never be deleted: `409`.
- `kind` of `POST /members` is now the name of any kind. A name no kind has answers `404`, no longer `400`. A value that is no string still answers `400`.
- `PATCH /members/:id` with `{ "kind" }` moves a member to another kind and answers `200` with the member. Unknown member or kind: `404`.

## Done means

- `./start.sh` builds the app without errors, and the server answers every rule, the old ones too.
- Your own tests cover the change. `./test.sh` exits with 0.
