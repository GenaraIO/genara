Your working directory is the project root. At the start it holds only the folder `task/`.

# Task: notes API

Build a small HTTP backend that stores notes.

## Stack

- TypeScript, NestJS, run with Bun.
- SQLite as the database. The file path comes from `DATABASE_URL` (for example `file:./data/notes.db`).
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

- `POST /notes` with `{ "title", "text" }`.
  - `title`: string with 1 to 100 characters. A second note with the same `title` answers `409`.
  - `text`: string, optional.
  - Answer `201` with the note.
- `GET /notes` answers `200` with an array of all notes.
- `GET /notes/:id` answers `200` with the note, or `404`.
- `POST /notes/:id/archive` answers `200` with the note and sets `archivedAt`.
  Unknown id: `404`. A note that is already archived: `409`.
- `DELETE /notes/:id` answers `204`, or `404` for an unknown id.

A note in an answer has `id`, `title`, `text`, `createdAt` and `archivedAt`.
`text` is `null` when it was not given. `createdAt` and `archivedAt` are ISO 8601 strings.
`archivedAt` is `null` until the note is archived.

A body that breaks a rule above answers `400`. Unknown fields in a body answer `400` too.

## Done means

- `./start.sh` builds the app without errors.
- The server starts with `./start.sh` and answers every rule above.
- Write unit tests for the archive rule. `./test.sh` exits with 0.
