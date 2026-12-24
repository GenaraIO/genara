# Change request: branches

The library is growing. It now has several branches, and every branch keeps its own copies of a book.
Members borrow and return books at a branch. Staff move copies between branches.

Change the library API you built in this folder. Keep the stack and the run contract of `TASK.md`.
Existing data does not need to survive: the check starts with a fresh database.

## What changes

These rules of `TASK.md` change. Every other rule of `TASK.md` stays as it is.

1. `POST /books` no longer takes `copies`. The body is `{ "title", "author", "isbn" }`.
   A body with `copies` answers `400` like any unknown field. A new book has no copies anywhere.
2. A book in an answer has a new field `branches`. `copies` and `available` are now totals over all branches.
3. `POST /loans` needs a `branchId`. The copy is lent at that branch.
4. `POST /loans/:id/return` takes an optional body `{ "branchId" }`. The copy goes to the branch where it comes back.
5. A loan in an answer has two new fields: `branchId` and `returnBranchId`.
6. `DELETE /books/:id` also removes the book's copies at every branch.

## Branches

- `POST /branches` with `{ "name", "code" }`.
  - `name`: non-empty string.
  - `code`: 2 to 8 characters, only the uppercase letters `A` to `Z` and the digits `0` to `9`.
  - Answer `201` with `{ id, name, code }`. A second branch with the same `code` answers `409`.
- `GET /branches` answers `200` with an array of all branches.
- `GET /branches/:id` answers `200` with the branch, or `404`.
- `DELETE /branches/:id` answers `204`. Unknown id: `404`.
  A branch that still holds at least one copy of any book answers `409`. A lent copy counts (see below).

## Copies at a branch

Every copy of a book belongs to exactly one branch.
A lent copy still belongs to the branch where it was lent, until it comes back.

- `POST /branches/:id/stock` with `{ "bookId", "copies" }` adds new copies of a book to the branch.
  - `copies`: integer, at least 1.
  - Unknown branch or book: `404`.
  - Answer `200` with the stock entry of that book at that branch after the addition.
  - Adding again adds up: 2 copies, then 3 copies, gives 5 copies.
- `GET /branches/:id/stock` answers `200` with the stock entries of every book that has at least one copy
  at the branch, or `404` for an unknown branch.

A stock entry has `branchId`, `bookId`, `copies` and `available`.
`copies` is the number of copies that belong to the branch.
`available` is `copies` minus the active loans of that book lent at that branch.

## Books

A book in an answer has `id`, `title`, `author`, `isbn`, `copies`, `available` and `branches`.

- `branches` is an array with the stock entry of every branch that holds at least one copy of the book.
- `copies` is the sum of `copies` over all branches. `available` is the sum of `available`.
- A new book answers `copies` 0, `available` 0 and `branches` `[]`.

## Loans

- `POST /loans` with `{ "bookId", "memberId", "branchId" }`.
  - Unknown book, member or branch: `404`.
  - No available copy of the book at that branch: `409`. This holds even if another branch has a free copy.
  - The limit of 3 active loans per member stays. A fourth answers `409`.
  - Otherwise `201` with the loan.
- `POST /loans/:id/return` with an optional body `{ "branchId" }`.
  - Without a body, or with an empty body `{}`, the copy goes back to the branch where it was lent.
  - With `branchId`, the copy now belongs to that branch. The lending branch has one copy less,
    the returning branch one copy more. The totals of the book stay the same.
  - Unknown loan: `404`. Unknown branch: `404`, and the loan stays active. A loan that is already returned: `409`.
  - Otherwise `200` with the loan.

A loan in an answer has `id`, `bookId`, `memberId`, `branchId`, `loanedAt`, `returnedAt` and `returnBranchId`.
`branchId` is the branch where the copy was lent.
`returnBranchId` is the branch where the copy came back, or `null` while the loan is active.

## Transfers

- `POST /transfers` with `{ "bookId", "fromBranchId", "toBranchId", "copies" }` moves copies between branches.
  - `copies`: integer, at least 1.
  - `fromBranchId` and `toBranchId` must differ. The same branch twice answers `400`.
  - Unknown book or branch: `404`.
  - Fewer available copies of the book at `fromBranchId` than `copies`: `409`. Lent copies cannot move.
  - Otherwise `201` with the transfer. The source branch has `copies` fewer, the target branch `copies` more.

A transfer in an answer has `id`, `bookId`, `fromBranchId`, `toBranchId`, `copies` and `transferredAt`.
`transferredAt` is an ISO 8601 string.

## Validation and order of checks

A body that breaks a rule above answers `400`. Unknown fields in a body answer `400` too.
A broken body answers `400` before any `404`. A `404` comes before any `409`.

## Done means

- `./start.sh` builds the app without errors.
- The server starts with `./start.sh` and answers every rule of `TASK.md`, as changed here.
- Update the unit tests for the loan rules, and add tests for lending and returning at a branch.
  `./test.sh` exits with 0.
