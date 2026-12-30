Your working directory is the project root. At the start it holds only the folder `task/`.

# Task: library lending API

Build a small HTTP backend for a library. It stores books, members and loans.

## Stack

- TypeScript, NestJS, run with Bun.
- SQLite as the database. The file path comes from `DATABASE_URL` (for example `file:./data/library.db`).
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

### Books

- `POST /books` with `{ "title", "author", "isbn", "copies" }`.
  - `title` and `author`: non-empty strings.
  - `isbn`: exactly 10 or exactly 13 digits.
  - `copies`: integer, at least 1.
  - Answer `201` with the book. A second book with the same `isbn` answers `409`.
- `GET /books` answers `200` with an array of all books.
- `GET /books/:id` answers `200` with the book, or `404`.
- `DELETE /books/:id` answers `204`. Unknown id: `404`. A book with an active loan: `409`.

A book in an answer has `id`, `title`, `author`, `isbn`, `copies` and `available`.
`available` is `copies` minus the number of active loans of that book.

### Members

- `POST /members` with `{ "name", "email" }`. `name` is non-empty, `email` is a valid e-mail address.
  Answer `201` with `{ id, name, email }`. A second member with the same `email` answers `409`.
- `GET /members/:id` answers `200` with the member, or `404`.
- `GET /members/:id/loans` answers `200` with the member's active loans, or `404` for an unknown member.

### Loans

- `POST /loans` with `{ "bookId", "memberId" }`.
  - Unknown book or member: `404`.
  - No copy available: `409`.
  - A member may hold at most 3 active loans. A fourth answers `409`.
  - Otherwise `201` with the loan.
- `POST /loans/:id/return` answers `200` with the loan and sets `returnedAt`.
  Unknown loan: `404`. A loan that is already returned: `409`.

A loan in an answer has `id`, `bookId`, `memberId`, `loanedAt` and `returnedAt`.
`loanedAt` and `returnedAt` are ISO 8601 strings. `returnedAt` is `null` while the loan is active.
A loan is active while `returnedAt` is `null`.

### Validation

A body that breaks a rule above answers `400`. Unknown fields in a body answer `400` too.

## Done means

- `./start.sh` builds the app without errors.
- The server starts with `./start.sh` and answers every rule above.
- Write unit tests for the loan rules. `./test.sh` exits with 0.
