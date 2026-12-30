# Change request 7: late fees

Change the library API in this folder. Every rule of `TASK.md` and of the change requests before this one stays, unless this
file changes it. Keep the stack and the run contract of `TASK.md`. Existing data does not need to survive.

## What changes

A loan that comes back late costs a fee. All amounts are integers in cents.

- `POST /loans/:id/return` takes an optional body `{ "returnedAt" }`, an ISO 8601 date and time. It may lie in the future. Without a body, or
  with `{}`, it is the current time. A time before `loanedAt` answers `409`.
- A loan in an answer has the new field `fee`: `null` while the loan is active. After the return it is 50 for every started day (24 hours) after
  `dueAt`, and `0` for a loan that came back in time.
- A member in an answer has the new field `balance`: the fees of the member's loans minus the payments. It is `0` for a new member.
- `POST /members/:id/payments` with `{ "amount" }`, an integer of at least 1, answers `200` with the member after the payment. Unknown member: `404`. An
  amount above the balance: `409`.
- While `balance` is 1000 or more, `POST /loans` and `POST /loans/:id/renew` answer `409` for this member.
- `DELETE /members/:id` answers `409` while `balance` is above 0.

## Done means

- `./start.sh` builds the app without errors, and the server answers every rule, the old ones too.
- Your own tests cover the change. `./test.sh` exits with 0.
