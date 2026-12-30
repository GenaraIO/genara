# Change request 4: reservations

Change the library API in this folder. Every rule of `TASK.md` and of the change requests before this one stays, unless this
file changes it. Keep the stack and the run contract of `TASK.md`. Existing data does not need to survive.

## What changes

Members can queue for a book that is lent out.

- `POST /books/:id/reservations` with `{ "memberId" }` answers `201` with the reservation. Unknown book or member: `404`. It answers `409` when
  - the member already has a reservation of this book,
  - the member has an active loan of this book, or
  - the book has more available copies than reservations, so the member could borrow it now.
- A reservation in an answer has `id`, `bookId`, `memberId`, `createdAt` (ISO 8601) and `position`. The first in the queue has `position` 1.
- `GET /books/:id/reservations` answers `200` with the reservations of the book in the order of the queue, or `404`.
- `DELETE /reservations/:id` answers `204`, or `404`. The members behind it move up.

Reservations change these rules:

- `POST /loans`: a member with a reservation may borrow the book when `available` is at least the member's `position`. A member without one
  may borrow it when `available` is greater than the number of reservations. Otherwise: `409`. The loan ends the member's reservation.
- `POST /loans/:id/renew` answers `409` while the book has a reservation.
- `DELETE /books/:id` also removes the reservations of the book.

`available` of a book is counted as before. Reservations do not change it.

## Done means

- `./start.sh` builds the app without errors, and the server answers every rule, the old ones too.
- Your own tests cover the change. `./test.sh` exits with 0.
