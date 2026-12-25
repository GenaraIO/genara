# Change request: batches, approvals, reminders and product status

The company starts to trade goods with an expiry date and needs to know which customer got which batch.
Purchase orders need an approval. Customers who do not pay get reminders with a fee. A product can be phased out.

Change the ERP API you built in this folder. Keep the stack, the run contract and the conventions of `TASK.md`.
Existing data does not need to survive: the check starts with a fresh database.
Every rule of `TASK.md` that this file does not name stays as it is.

## 1. Batches

### Batches `/batches`

Standard endpoints. Filter: `productId`. Fields:
- `productId`: id of a product, fixed.
- `number`: text, unique within the product.
- `expiresOn`: date or null, optional.

Answer adds: `stock`, the stock of the batch over all bins. Delete `409`: a stock movement or a count of a stocktake names the batch.
A product with a batch cannot be deleted: `409`.

### Stock per batch

Every piece of stock now belongs to a batch. Stock rule 1 now holds per batch: the stock of a batch in a bin never falls below 0. Rules 2 and 3 stay.

These bodies take a new required field `batchId`, id of a batch. Without it: `400`. Unknown batch: `404`.

- `POST /stock-movements`, `POST /transfers`, `PUT /stocktakes/:id/counts` and `POST /returns`: a batch of another product than `productId` answers `409`.
- `POST /purchase-orders/:id/receipts`: a batch of another product than the one of the line answers `409`.
- `POST /shipments`: every entry of `lines` has a `batchId`. A batch of another product than the one of the order line answers `409`.
  Two entries with the same `orderLineId`, `binId` and `batchId` answer `400`; different batches of a line from one bin are fine.

The answers change with them:

- A stock movement, a transfer, a return, a line of a shipment and a count of a stocktake have a new field `batchId`.
  A stocktake counts per bin and batch: `expected` is the stock of the batch in the bin.
- `GET /bins/:id/stock` answers an entry `{ productId, batchId, quantity }` per batch with a stock above 0, ordered by the `sku` of the product, then by the `number` of the batch.
- `GET /stock-movements` has a new filter `batchId`.
- A return takes back only what the shipment holds: more than the shipment holds of the batch minus what was returned of it from this shipment already: `409`.

### Expiry

- `POST /shipments` has a new required field `date`, a date, and the shipment has it in its answer. A batch whose `expiresOn` is before `date`: `409`.
- `GET /reports/expiring?on=…` answers an array of `{ batchId, number, productId, sku, expiresOn, stock }` for every batch with a stock above 0 and an `expiresOn` on or before `on`,
  ordered by `expiresOn`, then `sku`, then `number`. `on` is required.

### Trace

`GET /batches/:id/trace` answers `200` with an array of `{ customerId, name, shipped, returned }`, one entry per customer who got the batch, ordered by `name`, or `404`.
`shipped` and `returned` are the quantities of this batch over all shipments to the customer.

## 2. Approval of purchase orders

- An employee has a new field `approvalLimit`: cents, optional, default 0.
- A purchase order has a new status `approved` between `draft` and `ordered`, and a new field `approvedById` in its answer, `null` until it is approved.
- `POST /purchase-orders/:id/approve` with `{ "employeeId" }` answers `200` with the purchase order, now `approved`, with `approvedById` set.
  Unknown purchase order or employee: `404`. `409`: not `draft`; the employee is not `active`; `total` is more than the `approvalLimit` of the employee.
- `POST /purchase-orders/:id/order` now works for `approved` only. Otherwise `409`.
- `POST /purchase-orders/:id/cancel` works for `approved` too.
- Delete of an employee who approved a purchase order: `409`.

## 3. Reminders

- `POST /invoices/:id/reminders` with `{ "date" }` answers `201` with `{ id, invoiceId, level, date, fee }`. Unknown invoice: `404`.
  - `level` counts from 1 to 3 per invoice. `fee` is 0 for level 1, 500 for level 2 and 1000 for level 3.
  - `409`: the invoice is `paid`; its `dueDate` is not before `date`; the last reminder is less than 7 days before `date`; it has three reminders already.
- `GET /invoices/:id/reminders` answers `200` with an array, lowest `level` first, or `404`.
- An invoice has two new fields in its answer: `fees`, the sum of the fees of its reminders, and `reminderLevel`, its highest level or 0.
  `open` is now `gross + fees - paid - credited`. This changes every number that is built from `open`.
- `POST /sales-orders/:id/confirm` answers `409` when the customer has an invoice with status `open` and `reminderLevel` 3.

## 4. Product status

- The field `discontinued` of a product is gone. It is replaced by `status`: one of `active`, `phase_out`, `discontinued`, optional, default `active`.
  A body with `discontinued` answers `400`. The filter `discontinued` is replaced by the filter `status`.
- A quote or sales order with a `discontinued` product answers `409`. A `phase_out` product may still be sold. For a quote this rule is new.
- A purchase order with a product that is not `active` answers `409`.
- A product cannot become `discontinued` while its `stock` is above 0: `409`.
- `GET /reports/low-stock` lists only products with the status `active`.

## Done means

- `./start.sh` builds the app without errors.
- The server starts with `./start.sh` and answers every rule of `TASK.md`, as changed here.
- Update the unit tests, and add tests for batches, approvals and reminders. `./test.sh` exits with 0.
