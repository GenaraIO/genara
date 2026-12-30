# Change request 1: member kinds

Change the library API in this folder. Every rule of `TASK.md` and of the change requests before this one stays, unless this
file changes it. Keep the stack and the run contract of `TASK.md`. Existing data does not need to survive.

## What changes

A member is a standard member or a student. Students may borrow more.

There is no feedback between the change requests that start here: no `task/FEEDBACK.md` appears. Make sure yourself that everything works.

- `POST /members` takes an optional `kind`: `"standard"` or `"student"`. Any other value answers `400`. Without it the member is
  `"standard"`.
- A member in an answer has the new field `kind`.
- A student may hold at most 5 active loans. A sixth answers `409`. A standard member still holds at most 3.

## Done means

- `./start.sh` builds the app without errors, and the server answers every rule, the old ones too.
- Your own tests cover the change. `./test.sh` exits with 0.
