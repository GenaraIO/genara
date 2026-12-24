Your working directory is the project root. At the start it holds only the folder `task/`.

# Task: greeting API

Build a very small HTTP backend. It stores nothing.

## Stack

- TypeScript, NestJS, run with Bun. No database.
- The server listens on `127.0.0.1` and the port in `PORT`.

## Run contract

Put two executable scripts in the project root. The acceptance check runs only these two scripts and calls the HTTP API.
It installs, builds and migrates nothing itself.

- `start.sh` installs the dependencies, builds the app, then starts the server in the foreground.
  The check runs it with `PORT` set. The server must answer within 10 minutes.
- `test.sh` runs your own tests and exits with 0 when they pass. The check runs it after the server stopped.

`start.sh` starts from a fresh copy of the project without `node_modules` or build output.
`test.sh` runs in the same copy afterwards.

## Rules

All bodies are JSON.

- `GET /greetings/:name` answers `200` with `{ "message": "Hello, <name>!" }`.
- `POST /sums` with `{ "a", "b" }`. Both are integers.
  Answer `200` with `{ "sum" }`, the sum of both.
  A body that breaks a rule answers `400`. Unknown fields in the body answer `400` too.

## Done means

- `./start.sh` builds the app without errors.
- The server starts with `./start.sh` and answers every rule above.
- Write a unit test for the sum. `./test.sh` exits with 0.
