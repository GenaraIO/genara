# Change request 8: edit a book

Change the library API in this folder. Every rule of `TASK.md` and of the change requests before this one stays, unless this
file changes it. Keep the stack and the run contract of `TASK.md`. Existing data does not need to survive.

## What changes

- `PATCH /books/:id` changes a book and answers `200` with it. The body holds one or more of `title`, `authorId`, `isbn` and `copies`, with the same rules as
  in `POST /books`. An empty body `{}` answers `400`.
  - Unknown book or author: `404`.
  - An `isbn` of another book: `409`. The book's own `isbn` is fine.
  - `copies` below the number of active loans of the book: `409`. Then nothing of the body is changed.

## Done means

- `./start.sh` builds the app without errors, and the server answers every rule, the old ones too.
- Your own tests cover the change. `./test.sh` exits with 0.
