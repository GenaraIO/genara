# Change request 5: members leave, books remember

Change the library API in this folder. Every rule of `TASK.md` and of the change requests before this one stays, unless this
file changes it. Keep the stack and the run contract of `TASK.md`. Existing data does not need to survive.

## What changes

- `DELETE /members/:id` answers `204`. Unknown id: `404`. A member with an active loan: `409`. The member's reservations go too, and the
  members behind them move up. The e-mail address can be used again.
- Returned loans of a deleted member stay. Their `memberId` is `null` from then on.
- `GET /books/:id/loans` answers `200` with all loans of the book, returned ones too, sorted by `loanedAt`, the latest first. Unknown book: `404`.
- `DELETE /books/:id` works as before: a book that has only returned loans can be deleted.

## Done means

- `./start.sh` builds the app without errors, and the server answers every rule, the old ones too.
- Your own tests cover the change. `./test.sh` exits with 0.
