# Change request 6: the book list

Change the library API in this folder. Every rule of `TASK.md` and of the change requests before this one stays, unless this
file changes it. Keep the stack and the run contract of `TASK.md`. Existing data does not need to survive.

## What changes

The list of books gets too long.

- `GET /books` now answers `200` with `{ "items", "total" }`. `items` holds books as before. They are sorted by `title`, then by `id`.
- It takes these query parameters, all optional and all together:
  - `limit`: integer from 1 to 100, `20` when left out. `offset`: integer, at least 0, `0` when left out.
  - `search`: only books whose title contains this text. Upper and lower case count as the same.
  - `available`: `true` lists only books with at least one available copy, `false` only books with none.
- `total` is the number of books that match, before `limit` and `offset`.
- A value that breaks a rule answers `400`. An unknown parameter answers `400` too.

## Done means

- `./start.sh` builds the app without errors, and the server answers every rule, the old ones too.
- Your own tests cover the change. `./test.sh` exits with 0.
