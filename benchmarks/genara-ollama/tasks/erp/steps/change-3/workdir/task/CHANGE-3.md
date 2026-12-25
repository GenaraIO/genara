# Third change request: price agreements, damaged returns, project bills and stock targets

Large customers get a fixed price for single products. Damaged goods that come back must not go into the stock again.
Projects are billed by the time spent. Every warehouse gets targets for its stock.

Change the ERP API you built in this folder. Keep the stack, the run contract and the conventions of `TASK.md`.
Existing data does not need to survive: the check starts with a fresh database.
Every rule of `TASK.md`, `CHANGE.md` and `CHANGE-2.md` that this file does not name stays as it is.

## 1. Price agreements `/agreements`

Standard endpoints. Filters: `customerId`, `productId`. Fields:
- `customerId`: id of a customer, fixed. `productId`: id of a product, fixed.
- `price`: cents.
- `validFrom`: date. `validTo`: date or null, optional; no `validTo` means open end. `validTo` before `validFrom` answers `400`, also when a `PATCH` leads to it.

`409`: another agreement of the customer for the product is valid on a day of this one. Both ends of a validity are included. The rule holds on `POST` and on `PATCH`.
A product with an agreement cannot be deleted: `409`. When a customer is deleted, its agreements go with it.

An agreement that is valid on the date wins over the price list and the discount of the group: `GET /customers/:id/price` then answers the price of the
agreement as `base` and as `price`, `discountPercent` 0 and the `source` `agreement`. Quotes and sales orders take their prices in the same way.

## 2. Damaged returns

- `POST /returns` has a new field `condition`: `good` or `damaged`, optional, default `good`. The answer has it too.
- A `damaged` return books no stock movement, so the `free` of the bin does not matter. Every other rule holds: it counts as returned from the shipment, and in the trace of the batch.
- `GET /returns` answers a page as in the standard endpoints. Filters: `shipmentId`, `condition`.

## 3. Project bills

- A time entry has a new field `billable`: boolean, optional, default `true`. Its answer adds `billId`, `null` until it is billed.
- `POST /projects/:id/bills` with `{ "until" }`, a date, bills every time entry of the project that is `billable`, has no bill yet and has a `date` up to and including `until`.
  It answers `201` with `{ id, projectId, until, entries, minutes, amount }`: how many time entries it bills, the sum of their `minutes` and the sum of their `cost`.
  Unknown project: `404`. No such time entry: `409`.
- `GET /projects/:id/bills` answers `200` with an array, oldest first, or `404`.
- `DELETE /projects/:id/bills/:billId` answers `204`. Its time entries have no bill again and can be billed anew. Unknown project, or no such bill of the project: `404`.
- A time entry with a bill cannot be changed or deleted: `PATCH` and `DELETE` answer `409`.
- A project has a new field `billed` in its answer: the sum of the `amount` of its bills.

## 4. Stock targets

- `PUT /warehouses/:id/targets/:productId` with `{ "minimum", "target" }` sets the target of a product in a warehouse and answers `200` with `{ productId, minimum, target }`.
  `minimum` is an integer, at least 1; `target` is an integer, at least `minimum`. Unknown warehouse or product: `404`.
- `GET /warehouses/:id/targets` answers `200` with an array of them, ordered by the `sku` of the product, or `404`.
- `DELETE /warehouses/:id/targets/:productId` answers `204`, or `404` when there is none.
- `GET /warehouses/:id/replenishment` answers `200` with an array of `{ productId, sku, available, minimum, target, missing }`, ordered by `sku`, or `404`. It has every product with a
  target in this warehouse and the status `active` whose `available` in the warehouse is below `minimum`. `available` is the stock in this warehouse minus what is reserved
  there, 0 when it has none. `missing` is `target - available`.
- A product with a target cannot be deleted: `409`. When a warehouse is deleted, its targets go with it.

## Done means

- `./start.sh` builds the app without errors.
- The server starts with `./start.sh` and answers every rule of `TASK.md`, `CHANGE.md` and `CHANGE-2.md`, as changed here.
- Update the unit tests, and add tests for agreements, project bills and stock targets. `./test.sh` exits with 0.
