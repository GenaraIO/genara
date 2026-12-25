Your working directory is the project root. At the start it holds only the folder `task/`.

# Task: ERP API

Build an HTTP backend for a wholesale company. It covers the organisation, the catalog, customers, purchasing,
the warehouse, sales, invoicing, projects, support and reports.

## Stack

- TypeScript, NestJS, run with Bun.
- SQLite as the database. The file path comes from `DATABASE_URL` (for example `file:./data/erp.db`).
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

## Conventions

These hold for every resource below.

- All ids are strings that the server generates. All bodies are JSON.
- Check a request in this order: body and query rules (`400`), then unknown ids (`404`), then conflicts (`409`).
  A refused request changes nothing.
- A body that breaks a rule answers `400`. Unknown fields in a body answer `400` too.
- Kinds of fields:
  - *text*: a non-empty string.
  - *id of X*: a non-empty string; it answers `404` when no such X exists.
  - *date*: a calendar date as `YYYY-MM-DD`. `2027-02-30` is no date.
  - *cents*: an integer, at least 0.
  - *email*: a valid e-mail address.
- A field is required unless it is marked *optional*. An optional field that is left out takes its default.
  Only a field marked *or null* accepts `null`; when it is optional too, its default is `null`.
- *Unique* means: a second entry with the same value answers `409`, on `POST` and on `PATCH`.
- An answer with a resource has `id`, all its fields, and the extra fields listed under "Answer adds".

**Standard endpoints** of a resource `/things`:

- `POST /things` answers `201` with the thing.
- `GET /things` answers `200` with a page: `{ "items": [...], "total": n }`. `total` counts all matches.
  The query takes `limit` (integer from 1 to 100, default 20) and `offset` (integer, at least 0, default 0).
  A listed filter keeps only the things whose field equals the value; several filters all apply. A filter with an unknown id
  gives an empty page. A `limit`, `offset` or filter value that breaks the rule of its field answers `400`.
  The order is by creation, oldest first, unless the section says otherwise.
- `GET /things/:id` answers `200` with the thing, or `404`.
- `PATCH /things/:id` takes any part of the `POST` fields, with the same rules, and answers `200` with the thing.
  `{}` changes nothing. A field marked *fixed* cannot be changed: it answers `400` like an unknown field.
- `DELETE /things/:id` answers `204`, or `404`. "Delete `409`:" lists what still blocks it.

"No `PATCH`" or "No `DELETE`" means that this endpoint is not needed.

## Organisation

### Branches `/branches`

Standard endpoints. Fields:
- `code`: 2 to 6 characters, only `A` to `Z` and `0` to `9`. Unique.
- `name`, `city`: text.

Delete `409`: a department or warehouse of the branch exists.

### Departments `/departments`

Standard endpoints. Filter: `branchId`. Fields:
- `branchId`: id of a branch.
- `name`: text. Unique within the branch.

Delete `409`: an employee of the department exists.

### Employees `/employees`

Standard endpoints. Filters: `departmentId`, `role`. Fields:
- `departmentId`: id of a department.
- `name`: text. `email`: email, unique.
- `role`: one of `clerk`, `manager`, `technician`, `driver`.
- `hourlyRate`: cents.
- `active`: boolean, optional, default `true`.

Delete `409`: an absence, activity, task, time entry, support ticket or comment names the employee.

Skills of an employee:
- `PUT /employees/:id/skills/:skillId` with `{ "level" }`, an integer from 1 to 5, sets or replaces the level.
  It answers `200` with `{ skillId, name, level }`. Unknown employee or skill: `404`.
- `GET /employees/:id/skills` answers `200` with an array of `{ skillId, name, level }`, ordered by `name`, or `404`.
- `DELETE /employees/:id/skills/:skillId` answers `204`, or `404` when the employee does not have the skill.

### Skills `/skills`

Standard endpoints. Field `name`: text, unique. Delete `409`: an employee has the skill.

### Absences `/absences`

Standard endpoints, no `PATCH`. Filters: `employeeId`, `status`. Fields:
- `employeeId`: id of an employee.
- `kind`: one of `vacation`, `sick`, `training`.
- `from`, `to`: dates. `to` before `from` answers `400`.

Answer adds: `status` and `days`, the number of calendar days including both ends.
`status` is `requested`, `approved` or `rejected`. A new absence is `requested`; one of kind `sick` is `approved` at once.

- An absence that shares a day with another absence of the employee that is not `rejected`: `409`.
- `POST /absences/:id/approve` and `POST /absences/:id/reject` answer `200` with the absence. Not `requested`: `409`.
- Delete `409`: the absence is `approved`.

## Catalog

### Categories `/categories`

Standard endpoints. Fields:
- `name`: text. Unique among the categories with the same `parentId`; the categories without a parent count as one group.
- `parentId`: id of a category or null, optional.

Answer adds: `path`, the names from the root to the category joined with ` / `, for example `Tools / Saws`.

- A `PATCH` that makes a category its own parent or puts it below one of its own descendants: `409`.
- `GET /categories/:id/products` answers `200` with an array of the products of the category and all its descendants,
  ordered by `sku`, or `404`.
- Delete `409`: a category below it or a product in it exists.

### Units `/units`

Standard endpoints. Fields: `code`: 1 to 5 characters, only `a` to `z`, unique. `name`: text. Delete `409`: a product uses the unit.

### Tax rates `/tax-rates`

Standard endpoints. Fields: `name`: text, unique. `percent`: integer from 0 to 100. Delete `409`: a product uses the rate.

### Products `/products`

Standard endpoints. Filters: `categoryId`, `discontinued` (`true` or `false`), and `q`: keeps the products whose `name` or `sku`
contains the text, upper and lower case alike. Fields:
- `sku`: 3 to 20 characters, only `A` to `Z`, `0` to `9` and `-`. Unique.
- `name`: text.
- `categoryId`: id of a category. `unitId`: id of a unit. `taxRateId`: id of a tax rate.
- `price`: cents.
- `minStock`: integer, at least 0, optional, default 0.
- `discontinued`: boolean, optional, default `false`.

Answer adds: `stock`, `reserved` and `available`, summed over all warehouses. See "Stock".

Delete `409`: a price of a price list, an offer, a stock movement, equipment, or a line of a purchase order, quote or
sales order names the product.

### Price lists `/price-lists`

Standard endpoints. Fields:
- `name`: text, unique.
- `validFrom`: date. `validTo`: date or null, optional. `validTo` before `validFrom` answers `400`,
  on `PATCH` too, where a field that is left out keeps its value.

Delete `409`: a customer group uses the list. Its prices go with it.

Prices of a list:
- `PUT /price-lists/:id/prices/:productId` with `{ "price" }`, cents, sets or replaces the price. It answers `200` with
  `{ productId, price }`. Unknown list or product: `404`.
- `GET /price-lists/:id/prices` answers `200` with an array of `{ productId, price }`, ordered by the `sku` of the product, or `404`.
- `DELETE /price-lists/:id/prices/:productId` answers `204`, or `404` when the list has no price for the product.

## Customers

### Customer groups `/customer-groups`

Standard endpoints. Fields:
- `name`: text, unique.
- `discountPercent`: integer from 0 to 100.
- `priceListId`: id of a price list or null, optional.

Delete `409`: a customer is in the group.

### Customers `/customers`

Standard endpoints. Filters: `groupId`, `blocked` (`true` or `false`), and `q`, a text in `name` or `email`, upper and lower case alike. Fields:
- `name`: text. `email`: email, unique.
- `groupId`: id of a customer group or null, optional.
- `creditLimit`: cents.
- `blocked`: boolean, optional, default `false`.

Answer adds: `openBalance`, the sum of `open` over the invoices of the customer.

Delete `409`: a quote, sales order, project, support ticket or equipment of the customer exists.
Otherwise the contacts, addresses and activities of the customer go with it.

The price of a product for a customer:
- `GET /customers/:id/price?productId=…&date=…` answers `200` with `{ productId, base, discountPercent, price, source }`.
  Both query fields are required. Unknown customer or product: `404`.
- The price list of the customer's group counts when `date` is in its validity (both ends included; no `validTo` means open end)
  and it has a price for the product. Then `base` is that price and `source` is `list`.
  Otherwise `base` is the `price` of the product and `source` is `product`.
- `discountPercent` is the one of the group, or 0 without a group. `price` is `floor(base * (100 - discountPercent) / 100)`.

### Contacts `/contacts`

Standard endpoints. Filter: `customerId`. Fields:
- `customerId`: id of a customer, fixed.
- `name`: text. `email`: email. `phone`: text or null, optional.
- `primary`: boolean, optional, default `false`.

A customer has at most one primary contact: setting `primary` to `true` sets it to `false` on the others of the customer.

### Addresses `/addresses`

Standard endpoints. Filters: `customerId`, `kind`. Fields:
- `customerId`: id of a customer, fixed.
- `kind`: one of `billing`, `shipping`.
- `street`, `zip`, `city`: text. `country`: exactly two characters from `A` to `Z`.

A second `billing` address of a customer: `409`. Delete `409`: a sales order names the address.

### Leads `/leads`

Standard endpoints. Filters: `status`, `source`. Fields: `name`: text. `email`: email. `source`: one of `web`, `fair`, `referral`.

Answer adds: `status` and `customerId`. `status` is `new`, `qualified`, `converted` or `lost`. A new lead is `new`, its `customerId` is `null`.

- `POST /leads/:id/qualify` answers `200` with the lead. Not `new`: `409`.
- `POST /leads/:id/lose` answers `200` with the lead. Neither `new` nor `qualified`: `409`.
- `POST /leads/:id/convert` with `{ "creditLimit" }`, cents, creates a customer with the `name` and `email` of the lead, without a group,
  and answers `200` with the lead: `converted`, with the `customerId`. Not `qualified`: `409`. A customer with that `email` exists: `409`.
- `PATCH` and `DELETE` of a `converted` lead: `409`.

### Activities `/activities`

Standard endpoints, no `PATCH`. Filters: `customerId`, `employeeId`. The order is by `date`, newest first; on the same date by creation, oldest first. Fields:
- `customerId`: id of a customer. `employeeId`: id of an employee.
- `kind`: one of `call`, `mail`, `visit`.
- `note`: a string of 1 to 500 characters. `date`: date.

## Purchasing

### Suppliers `/suppliers`

Standard endpoints. Fields: `name`: text, unique. `email`: email. `leadDays`: integer from 0 to 365.
Delete `409`: an offer or purchase order of the supplier exists.

### Offers `/offers`

Standard endpoints. Filters: `supplierId`, `productId`. Fields:
- `supplierId`: id of a supplier, fixed. `productId`: id of a product, fixed. A second offer for the same pair: `409`.
- `price`: cents. `minQuantity`: integer, at least 1, optional, default 1.

`GET /products/:id/best-offer?quantity=n` answers `200` with the cheapest offer whose `minQuantity` is at most `quantity`.
On the same price the supplier with fewer `leadDays` wins. `quantity` is required, an integer, at least 1.
Unknown product or no such offer: `404`.

### Purchase orders `/purchase-orders`

Standard endpoints, no `PATCH`, no `DELETE`. Filters: `supplierId`, `status`. Fields:
- `supplierId`: id of a supplier. `warehouseId`: id of a warehouse.
- `lines`: an array of at least one `{ "productId", "quantity", "price" }`: id of a product, integer of at least 1, cents.
  The same product twice answers `400`.

A product that the supplier has no offer for: `409`.

An answer has `id`, `supplierId`, `warehouseId`, `status`, `total` and `lines`, each `{ id, productId, quantity, price, received }`,
in the order of the request. `total` is the sum of `quantity * price`.
`status` is `draft`, `ordered`, `received` or `cancelled`. A new one is `draft`.

- `POST /purchase-orders/:id/order` answers `200` with the purchase order, now `ordered`. Not `draft`: `409`.
- `POST /purchase-orders/:id/cancel` answers `200`, now `cancelled`. It works for `draft`, and for `ordered` while nothing is received. Otherwise `409`.
- `POST /purchase-orders/:id/receipts` with `{ "lineId", "binId", "quantity" }`: `quantity` is an integer, at least 1.
  - Unknown purchase order or bin, or a line that is not in this purchase order: `404`.
  - `409`: not `ordered`; more than `quantity - received` of the line; the bin is in another warehouse; the bin has too little `free`.
  - Otherwise it books a stock movement with the reason `receipt` and answers `200` with the purchase order.
    When every line is received in full, `status` becomes `received`.

## Warehouse

### Warehouses `/warehouses`

Standard endpoints. Filter: `branchId`. Fields: `branchId`: id of a branch. `name`: text, unique within the branch.
Delete `409`: a bin of the warehouse, or a purchase order, sales order or stocktake for it exists.

### Bins `/bins`

Standard endpoints. Filter: `warehouseId`. Fields:
- `warehouseId`: id of a warehouse, fixed.
- `code`: text, unique within the warehouse. `capacity`: integer, at least 1.

Answer adds: `used`, the sum of all quantities in the bin, and `free`, `capacity` minus `used`.
A `PATCH` with a `capacity` below `used`: `409`. Delete `409`: a stock movement names the bin.

### Stock

The stock of a product in a bin is the sum of its stock movements. The stock in a warehouse is the sum over its bins.
`reserved` of a product in a warehouse is the sum of `quantity - shipped` over the lines of the `confirmed` sales orders for that warehouse.
`available` is stock minus `reserved`.

These **stock rules** hold for everything that moves stock. A request that would break one answers `409`:
1. The stock of a product in a bin never falls below 0.
2. `used` of a bin never exceeds its `capacity`.
3. The stock of a product in a warehouse never falls below `reserved` there.

Endpoints:
- `POST /stock-movements` with `{ "binId", "productId", "quantity", "reason" }`: `quantity` is an integer other than 0,
  `reason` is one of `adjustment`, `damage`, `found`. It answers `201` with the movement.
- `GET /stock-movements` answers a page as in the standard endpoints. Filters: `binId`, `productId`, `reason`.
  `reason` can also be `receipt`, `shipment`, `transfer`, `return` or `stocktake`.
  A movement has `id`, `binId`, `productId`, `quantity`, `reason` and `createdAt`, an ISO 8601 string.
- `GET /bins/:id/stock` answers `200` with an array of `{ productId, quantity }` for every product with a stock above 0, ordered by `sku`, or `404`.
- `GET /warehouses/:id/stock` answers `200` with an array of `{ productId, quantity, reserved, available }` for every product
  with a stock above 0 in the warehouse, ordered by `sku`, or `404`.

### Transfers `/transfers`

- `POST /transfers` with `{ "productId", "fromBinId", "toBinId", "quantity" }`: `quantity` is an integer, at least 1.
  It moves stock from one bin to another, also between warehouses, and books two stock movements with the reason `transfer`.
  Unknown product or bin: `404`. The same bin twice: `409`. The stock rules hold. Otherwise `201`.
- `GET /transfers/:id` answers `200`, or `404`.

A transfer has `id`, the four fields and `createdAt`, an ISO 8601 string.

### Stocktakes `/stocktakes`

- `POST /stocktakes` with `{ "warehouseId" }` answers `201`. Unknown warehouse: `404`. An `open` stocktake of the warehouse exists: `409`.
- `GET /stocktakes/:id` answers `200`, or `404`.
- `PUT /stocktakes/:id/counts` with `{ "binId", "productId", "counted" }`: `counted` is an integer, at least 0.
  It sets or replaces the count of a product in a bin and answers `200` with the stocktake.
  Unknown stocktake, bin or product: `404`. The stocktake is `closed`: `409`. The bin is in another warehouse: `409`.
- `POST /stocktakes/:id/close` answers `200` with the stocktake, now `closed`. For every count with a `difference` other than 0 it books
  a stock movement of `difference` with the reason `stocktake`. Already `closed`: `409`. When the result of all these movements
  breaks a stock rule: `409`, nothing is booked and it stays `open`.

A stocktake has `id`, `warehouseId`, `status` (`open` or `closed`) and `counts`, each `{ binId, productId, expected, counted, difference }`,
in the order they were first set. `expected` is the stock at the moment of the last `PUT` of this count. `difference` is `counted - expected`.

## Sales

### Quotes `/quotes`

Standard endpoints, no `PATCH`, no `DELETE`. Filters: `customerId`, `status`. Fields:
- `customerId`: id of a customer.
- `date`, `validUntil`: dates. `validUntil` before `date` answers `400`.
- `lines`: an array of at least one `{ "productId", "quantity" }`: id of a product, integer of at least 1. The same product twice answers `400`.

An answer has `id`, `customerId`, `date`, `validUntil`, `status`, `net` and `lines`, each `{ productId, quantity, price }`, in the order of the request.
`price` is the `price` of the product for the customer on `date`, fixed when the quote is made. `net` is the sum of `quantity * price`.
`status` is `open`, `accepted` or `declined`. A new quote is `open`.

- `POST /quotes/:id/accept` with `{ "date", "warehouseId", "shippingAddressId" }` makes a sales order with that date, warehouse and address, and with the
  lines and prices of the quote. It answers `201` with the sales order; the quote is `accepted`.
  Unknown quote, warehouse or address: `404`. `409`: the quote is not `open`; `date` is after `validUntil`; every `409` of `POST /sales-orders`.
- `POST /quotes/:id/decline` answers `200` with the quote, now `declined`. Not `open`: `409`.

### Sales orders `/sales-orders`

Standard endpoints, no `PATCH`, no `DELETE`. Filters: `customerId`, `status`. Fields:
- `customerId`: id of a customer. `warehouseId`: id of a warehouse. `shippingAddressId`: id of an address.
- `date`: date.
- `lines`: as in a quote.

`409`: the customer is `blocked`; the address belongs to another customer or is not of kind `shipping`; a product is `discontinued`.

An answer has `id`, `customerId`, `warehouseId`, `shippingAddressId`, `quoteId`, `date`, `status`, `net`, `tax`, `gross` and `lines`,
each `{ id, productId, quantity, price, taxPercent, shipped }`, in the order of the request.
- `quoteId` is the quote it came from, or `null`.
- `price` is the price for the customer on `date`, or the one of the quote. `taxPercent` is the percent of the tax rate of the product. Both are fixed when the order is made.
- `net` is the sum of `quantity * price`. `tax` is the sum over the lines of `floor(quantity * price * taxPercent / 100)`. `gross` is `net + tax`.
- `status` is `draft`, `confirmed`, `shipped` or `cancelled`. A new order is `draft`.

Endpoints:
- `POST /sales-orders/:id/confirm` answers `200` with the order, now `confirmed`. `409`:
  - the order is not `draft`, or the customer is `blocked`;
  - the warehouse has less `available` than the `quantity` of a line;
  - the credit limit is not enough: `openBalance` of the customer, plus the `gross` of all their `confirmed` and `shipped` orders without
    an invoice, plus the `gross` of this order is more than `creditLimit`.
- `POST /sales-orders/:id/cancel` answers `200`, now `cancelled`. It works for `draft`, and for `confirmed` while nothing is shipped. Otherwise `409`.

### Shipments `/shipments`

- `POST /shipments` with `{ "orderId", "lines" }`: `lines` is an array of at least one `{ "orderLineId", "binId", "quantity" }`, `quantity` an integer of at least 1.
  Two entries with the same `orderLineId` and `binId` answer `400`.
  - Unknown order or bin, or a line that is not in this order: `404`.
  - `409`: the order is not `confirmed`; a bin is in another warehouse than the order; more than `quantity - shipped` of a line in total; a bin has too little stock of the product.
  - Otherwise it books a stock movement per entry with the reason `shipment`, raises `shipped` and answers `201` with the shipment.
    When every line is shipped in full, the order becomes `shipped`.
- `GET /shipments` answers a page as in the standard endpoints. Filter: `orderId`. `GET /shipments/:id` answers `200`, or `404`.

A shipment has `id`, `orderId`, `createdAt` (an ISO 8601 string) and `lines`, each `{ orderLineId, productId, binId, quantity }`.

### Returns `/returns`

- `POST /returns` with `{ "shipmentId", "productId", "binId", "quantity", "reason" }`: `quantity` is an integer, at least 1, `reason` is text.
  Unknown shipment, product or bin: `404`.
  `409`: more than the shipment holds of the product minus what was returned from it already; the bin has too little `free`.
  Otherwise it books a stock movement with the reason `return` and answers `201` with `id` and the five fields.
- `GET /returns/:id` answers `200`, or `404`.

A return changes neither the order nor its invoice.

## Invoicing

### Invoices `/invoices`

Standard endpoints, no `PATCH`, no `DELETE`. Filters: `customerId`, `status`, and `overdueOn`, a date: keeps the invoices with
status `open` and a `dueDate` before that date. Fields:
- `orderId`: id of a sales order. `date`, `dueDate`: dates. `dueDate` before `date` answers `400`.

`409`: the order is not `shipped`; the order has an invoice already.

An answer has `id`, `number`, `orderId`, `customerId`, `date`, `dueDate`, `net`, `tax`, `gross`, `paid`, `credited`, `open` and `status`.
- `number` is `INV-<year>-<n>`: the year of `date` and a number that counts per year from 1, with at least 4 digits: `INV-2027-0001`.
- `net`, `tax` and `gross` are those of the order. `paid` is the sum of its payments, `credited` the sum of its credit notes.
- `open` is `gross - paid - credited`. `status` is `paid` when `open` is 0, otherwise `open`.

### Payments `/payments`

Standard endpoints, no `PATCH`. Filter: `invoiceId`. Fields:
- `invoiceId`: id of an invoice. `amount`: integer, at least 1. `date`: date. `method`: one of `cash`, `transfer`, `card`.

An `amount` above `open` of the invoice: `409`. A deleted payment no longer counts in `paid`.

### Credit notes `/credit-notes`

Standard endpoints, no `PATCH`, no `DELETE`. Filter: `invoiceId`. Fields: `invoiceId`: id of an invoice. `amount`: integer, at least 1. `reason`: text.
An `amount` above `open` of the invoice: `409`.

## Projects

### Projects `/projects`

Standard endpoints. Filters: `customerId`, `status`. Fields:
- `customerId`: id of a customer, fixed.
- `name`: text, unique within the customer. `budgetMinutes`: integer, at least 0.

Answer adds: `status`, `spentMinutes` and `cost`, the sums of `minutes` and `cost` over the time entries of its tasks.
`status` is `active`, `on_hold` or `closed`. A new project is `active`.

- `POST /projects/:id/hold`: from `active` to `on_hold`. `POST /projects/:id/resume`: from `on_hold` to `active`.
  `POST /projects/:id/close`: from `active` or `on_hold` to `closed`; a task that is not `done`: `409`.
  Each answers `200` with the project. From any other status: `409`.
- Delete `409`: a task or milestone of the project exists.

### Milestones `/milestones`

Standard endpoints. Filter: `projectId`. Fields: `projectId`: id of a project, fixed. `name`: text. `dueDate`: date.

Answer adds: `progress`, `floor(100 * done / all)` over its tasks, or 0 without tasks. Delete `409`: a task names the milestone.

### Tasks `/tasks`

Standard endpoints. Filters: `projectId`, `assigneeId`, `status`. Fields:
- `projectId`: id of a project, fixed.
- `milestoneId`: id of a milestone or null, optional. A milestone of another project: `409`.
- `title`: text. `assigneeId`: id of an employee or null, optional. `estimateMinutes`: integer, at least 0.

Answer adds: `status`: `todo`, `doing` or `done`. A new task is `todo`. A new task in a project that is not `active`: `409`.

- `POST /tasks/:id/start`: from `todo` to `doing`. `409`: another status; no assignee; the project is not `active`; a prerequisite is not `done`.
- `POST /tasks/:id/finish`: from `doing` to `done`. `POST /tasks/:id/reopen`: from `done` to `todo`. Another status: `409`. All three answer `200` with the task.
- `PUT /tasks/:id/prerequisites/:otherId`, without a body, says that the other task has to be done first. It answers `200` with an array of all prerequisites
  of the task, as tasks, ordered by `title`. Unknown task: `404`. `409`: the same task; a task of another project; a circle of prerequisites. Setting it again changes nothing.
- `GET /tasks/:id/prerequisites` answers `200` with that array, or `404`.
- `DELETE /tasks/:id/prerequisites/:otherId` answers `204`, or `404` when it is no prerequisite.
- Delete `409`: a time entry names the task, or it is a prerequisite of another task.

### Time entries `/time-entries`

Standard endpoints. Filters: `taskId`, `employeeId`, and `from`, `to`: dates, both included. Fields:
- `taskId`: id of a task, fixed. `employeeId`: id of an employee, fixed. `date`: date, fixed.
- `minutes`: integer from 1 to 1440. `note`: a string of 1 to 200 characters or null, optional.

Answer adds: `cost`, `floor(minutes * hourlyRate / 60)` with the `hourlyRate` the employee had when the entry was made, also after a `PATCH`.

`409`: the task is not `doing` (on `POST` only); the employee has an `approved` absence on that date (on `POST` only); the minutes of the employee on that date would be more than 1440 in total.

## Support

### Equipment `/equipment`

Standard endpoints. Filters: `customerId`, `productId`. Fields:
- `serial`: text, unique. `productId`: id of a product, fixed. `customerId`: id of a customer, fixed.
- `installedOn`: date. `warrantyMonths`: integer from 0 to 120.

Answer adds: `warrantyUntil`, the date `warrantyMonths` months after `installedOn`. When that month has no such day, it is the last day of the month:
one month after `2027-01-31` is `2027-02-28`.

Delete `409`: a support ticket or maintenance plan names it.

### Maintenance plans `/maintenance-plans`

Standard endpoints. Filters: `equipmentId`, and `dueOn`, a date: keeps the plans whose `nextDueOn` is on or before it. Fields:
- `equipmentId`: id of equipment, fixed. `name`: text. `everyDays`: integer from 1 to 3650. `lastDoneOn`: date.

Answer adds: `nextDueOn`, the date `everyDays` days after `lastDoneOn`.

`POST /maintenance-plans/:id/done` with `{ "date" }` sets `lastDoneOn` and answers `200` with the plan. A `date` before `lastDoneOn`: `409`.

### SLA policies `/sla-policies`

Standard endpoints. Fields: `priority`: one of `low`, `normal`, `high`, `urgent`, unique. `responseHours`: integer from 1 to 720.

### Support tickets `/support-tickets`

Standard endpoints, no `DELETE`. Filters: `customerId`, `status`, `priority`, `assigneeId`, and `tagId`: keeps the tickets with that tag. Fields:
- `customerId`: id of a customer, fixed.
- `equipmentId`: id of equipment or null, optional. Equipment of another customer: `409`.
- `subject`: text. `priority`: one of `low`, `normal`, `high`, `urgent`.
- `openedAt`: an ISO 8601 date and time in UTC such as `2027-03-01T08:00:00Z`, fixed.

Answer adds: `status`, `assigneeId` and `dueAt`. A new ticket is `open`, its `assigneeId` is `null`.
`dueAt` is `openedAt` plus the `responseHours` of the policy for the `priority`, as ISO 8601, or `null` when there is no policy.
It is set when the ticket is made, and again when a `PATCH` sets `priority`. A later change of the policy does not touch it.

- `POST /support-tickets/:id/assign` with `{ "employeeId" }` sets the assignee. An `open` ticket becomes `in_progress`. Unknown ticket or employee: `404`.
  `409`: the employee is not `active`; the ticket is `resolved` or `closed`.
- `POST /support-tickets/:id/resolve`: from `in_progress` to `resolved`. `/reopen`: from `resolved` to `in_progress`. `/close`: from `resolved` to `closed`. Another status: `409`.
- All four answer `200` with the ticket. A `PATCH` of a `closed` ticket: `409`.

Comments of a ticket:
- `POST /support-tickets/:id/comments` with `{ "employeeId", "text", "internal" }`: `employeeId` is the id of an employee or null, optional. `text` is a string of
  1 to 1000 characters. `internal` is a boolean, optional, default `false`. It answers `201` with `{ id, ticketId, employeeId, text, internal, createdAt }`.
  Unknown ticket or employee: `404`. The ticket is `closed`: `409`.
- `GET /support-tickets/:id/comments` answers `200` with an array of its comments, oldest first, or `404`.

### Tags `/tags`

Standard endpoints. Field `name`: text, unique. A deleted tag disappears from its tickets.

- `PUT /support-tickets/:id/tags/:tagId`, without a body, puts the tag on the ticket. It answers `200` with an array of the tags of the ticket, ordered by `name`.
  Unknown ticket or tag: `404`. Setting it again changes nothing.
- `GET /support-tickets/:id/tags` answers `200` with that array, or `404`.
- `DELETE /support-tickets/:id/tags/:tagId` answers `204`, or `404` when the ticket does not have the tag.

## Reports

Every query field is required unless it is marked optional; a missing or broken one answers `400`. `to` before `from` answers `400`.

- `GET /reports/revenue?from=…&to=…`: the invoices with a `date` in the range, both ends included. An array of `{ customerId, name, invoices, net, gross }`, one entry per
  customer with such an invoice, ordered by `net`, highest first, then by `name`. `invoices` is their number.
- `GET /reports/receivables?on=…`: `{ open, overdue, customers }`. `customers` is an array of `{ customerId, name, open, overdue }` for every customer with an `openBalance` above 0,
  ordered by `name`. `open` is the open balance, `overdue` the part of it from invoices with a `dueDate` before `on`. The outer `open` and `overdue` are the sums.
- `GET /reports/low-stock`: an array of `{ productId, sku, available, minStock, missing }` for every product that is not `discontinued` and has less `available` than `minStock`,
  ordered by `sku`. `missing` is `minStock - available`.
- `GET /reports/stock-value?warehouseId=…`: `{ warehouseId, items, total }`. `items` is an array of `{ productId, quantity, value }` for every product with a stock above 0 in the warehouse,
  ordered by `sku`. `value` is `quantity` times the `price` of the product, `total` their sum. Unknown warehouse: `404`.
- `GET /reports/workload?employeeId=…&from=…&to=…`: `{ employeeId, minutes, cost, projects }` over the time entries of the employee in the range, both ends included.
  `projects` is an array of `{ projectId, name, minutes }`, ordered by `name`. Unknown employee: `404`.

## Done means

- `./start.sh` builds the app without errors.
- The server starts with `./start.sh` and answers every rule above.
- Write unit tests for the stock, sales order, invoice and time entry rules. `./test.sh` exits with 0.
