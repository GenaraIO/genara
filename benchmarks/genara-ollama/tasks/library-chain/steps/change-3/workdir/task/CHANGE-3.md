# Change request 3: authors

Change the library API in this folder. Every rule of `TASK.md` and of the change requests before this one stays, unless this
file changes it. Keep the stack and the run contract of `TASK.md`. Existing data does not need to survive.

## What changes

Authors become things of their own.

- `POST /authors` with `{ "name" }`, a non-empty string, answers `201` with `{ id, name }`. A second author with the same name answers `409`.
- `GET /authors` answers `200` with an array of all authors. `GET /authors/:id` answers `200` with the author, or `404`.
- `DELETE /authors/:id` answers `204`. Unknown id: `404`. An author with at least one book: `409`.
- `POST /books` takes `authorId` in place of `author`. The body is `{ "title", "authorId", "isbn", "copies" }`. A body with `author` answers `400`
  like any unknown field. An unknown author answers `404`.
- `author` of a book in an answer is now an object: `{ id, name }`.

## Done means

- `./start.sh` builds the app without errors, and the server answers every rule, the old ones too.
- Your own tests cover the change. `./test.sh` exits with 0.
