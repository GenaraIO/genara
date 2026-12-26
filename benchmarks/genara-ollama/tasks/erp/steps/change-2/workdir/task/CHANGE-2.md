# Second change request: delivery, supplier invoices, payment terms and waiting tickets

Goods go out with a carrier, and the company wants to see what arrives late. It also checks and pays the invoices of its
suppliers in the ERP now. Every customer has its own payment terms. A support ticket can wait for the customer.

Change the ERP API you built in this folder. Keep the stack, the run contract and the conventions of `TASK.md`.
Existing data does not need to survive: the check starts with a fresh database.
Every rule of `TASK.md` and `CHANGE.md` that this file does not name stays as it is.

## 1. Delivery

### Carriers `/carriers`

Standard endpoints. Fields: `name`: text, unique. `maxDays`: integer from 1 to 60, the days a delivery may take.
Delete `409`: a shipment names the carrier.

### Shipments

- `POST /shipments` takes two new fields: `carrierId`, id of a carrier or null, optional; `trackingCode`, text or null, optional.
  A `trackingCode` without a `carrierId` answers `400`.
- The answer of a shipment has `carrierId`, `trackingCode` and `deliveredOn`, which is `null` until it is delivered.
- `POST /shipments/:id/deliver` with `{ "date" }` answers `200` with the shipment, now with `deliveredOn`. Unknown shipment: `404`.
  `409`: it is delivered already; `date` is before the `date` of the shipment.
- `GET /shipments` has a new filter `carrierId`.
- `GET /reports/late-deliveries?on=…` answers an array of `{ shipmentId, orderId, carrier, dueOn }` for every shipment that has a carrier, is not
  delivered, and has a `dueOn` before `on`, ordered by `dueOn`, then `carrier`. `dueOn` is the `date` of the shipment plus the `maxDays` of its carrier,
  `carrier` is the name. `on` is required.

## 2. Supplier invoices `/supplier-invoices`

Standard endpoints, no `PATCH`. Filters: `purchaseOrderId`, `supplierId`, `status`. Fields:
- `purchaseOrderId`: id of a purchase order.
- `number`: text, unique within the supplier.
- `date`, `dueDate`: dates. `dueDate` before `date` answers `400`.
- `amount`: integer, at least 1.

Answer adds: `supplierId`, the supplier of the purchase order; `status`, `open` or `paid`; `paidOn`, `null` until it is paid.

`409`: the purchase order is neither `ordered` nor `received`; the amounts of all supplier invoices of the purchase order would be more than its `total`.
Delete `409`: the supplier invoice is `paid`.

- `POST /supplier-invoices/:id/pay` with `{ "date" }` answers `200` with the supplier invoice, now `paid`, with `paidOn` set. Unknown: `404`. Already `paid`: `409`.
- A purchase order has a new field `billed` in its answer: the sum of the amounts of its supplier invoices.
- `POST /purchase-orders/:id/cancel` answers `409` when the purchase order has a supplier invoice.
- `GET /reports/payables?on=…` answers `200` with `{ open, overdue, suppliers }`. `suppliers` has an entry `{ supplierId, name, open, overdue }` for every supplier
  with an open supplier invoice, ordered by `name`. `open` is the sum of the amounts of the open ones, `overdue` that of the open ones with a `dueDate` before `on`.
  The two numbers outside are the sums over all suppliers. `on` is required.

## 3. Payment terms

- A customer has a new field `paymentDays`: integer from 0 to 365, optional, default 30. A customer made from a lead has 30.
- The `dueDate` of an invoice is optional now. Left out, it is `date` plus the `paymentDays` of the customer.
- `GET /customers/:id/statement?from=…&to=…` answers `200` with `{ opening, entries, closing }`. Unknown customer: `404`. Both query fields are required, `to` before `from` answers `400`.
  - An entry is `{ kind, id, date, amount }`. `invoice`: an invoice of the customer with its `gross`. `reminder`: a reminder with its `fee`, only when that is above 0.
    `payment`: a payment with its `amount` as a negative number. Credit notes have no date and are not part of the statement.
  - `entries` holds those from `from` to `to`, both included, ordered by `date`, on the same date invoices first, then reminders, then payments, then by creation.
  - `opening` is the sum of all entries before `from`. `closing` is `opening` plus the sum of `entries`.

## 4. Waiting tickets

- A support ticket has a new status `waiting` and a new field `waitingUntil` in its answer, a date or `null`. The filter `status` takes the new status too.
- `POST /support-tickets/:id/wait` with `{ "until" }`, a date: from `in_progress` to `waiting`, with `waitingUntil` set. Another status: `409`.
- `POST /support-tickets/:id/resume`: from `waiting` to `in_progress`, `waitingUntil` is `null` again. Another status: `409`.
- A comment without an employee (`employeeId` is `null`) on a `waiting` ticket resumes it in the same way.
- `POST /support-tickets/:id/assign` answers `409` for a `waiting` ticket.

## Done means

- `./start.sh` builds the app without errors.
- The server starts with `./start.sh` and answers every rule of `TASK.md` and `CHANGE.md`, as changed here.
- Update the unit tests, and add tests for deliveries, supplier invoices and the statement. `./test.sh` exits with 0.
