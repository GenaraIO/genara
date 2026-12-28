# genara-project-spec-ts

## Fields

Fields are uniquely identified by providing a name and a Datatype it belongs to.
How ever how to handle that when its derived?

## Services (spec 9.28.0)

- A service may carry an optional `baseUrl`, its base path (leading slash, up to 200 characters, for example `/api/orders`). Plugins may read it; none does yet.

## Connections, flows, functions, actors and workloads (spec 13.0.0)

The design is `docs/design/connections.md` in this repository; this package is its contract.

- **`connections` hold all access**, one directed edge per pair of ends, once per project:
  `{ from, to, access? }`. An end is an `ElementRef` `{ type, id, endpointKey? }` of kind `endpoint`, `function`, `event`,
  `cronJob`, `database`, `externalTool` (optionally one manifest endpoint) or `actor`. **A service is never an end:** its
  endpoints and functions are, and what a service may do is the union of what they may do.
- The id is derived from the two ends: `connectionIdOf(from, to)`, `cn_` and 20 base32 characters of a SHA-256. Drawing the
  same pair again finds the same connection; it only raises `access`. The schema refuses a record key that is not the derived id.
- `CONNECTION_TARGETS` / `pairAllowed` hold the allowed pairs and directions. `access` (`read` | `readwrite`, absent means
  `readwrite`) sits only on a connection into a database.
- **`flows`** (were workflows) only reference connections: `nodes` (`{ ref, position }`, one element may have several) and
  `edges` (`{ connectionId, fromNode, toNode }`). A flow grants nothing; deleting it or an edge takes no access away.
  `placeMissingPositions(flow)` places nodes without a position: a caller left of its callee, below what is drawn.
  `layeredLayout(ids, edges)` is the layout underneath (`COLUMN_WIDTH` 280, `ROW_HEIGHT` 160).
- **`functions`** (were processes, same ids): `{ name, description, serviceId, inputDataTypeId?, outputDataTypeId? }`.
- **`actors`**: `{ name, identity }`, the identity `public` (World), `authenticated` (any valid token) or
  `{ kind: "role", role }` (a token whose role claim holds it, `rolePattern`).
- **`workloads`**: `{ name, serviceIds }`, the services that run as one process (were the `groups` option of genara/nestjs
  and genara/commander). A service is in at most one; one in none is a workload of its own (`workloadOf`).
- An endpoint is closed until a connection lets a caller in; one from `World` makes it public.
- **`effectiveAccess(spec)`** derives the rest: `resources` (a service's highest level on a database), `calls` (who may call
  an endpoint: `SERVICE` by id, `PUBLIC`, `AUTHENTICATED`, `ROLE` by role), `functionCalls` (with `kind` `in-process` within a
  workload, `rpc` across), `toolTargets` and `toolCalls`. Each carries the `flowIds` that draw it.
  `cronJobLayout(spec)` lists the functions each cron job starts.
- `connectionIssues` (part of the schema) checks ends, pairs, ids and edges; `connectionWarnings` names a connection no
  flow draws and a function called over RPC without types.
- **`migrateSpec12To13(spec)`** reads a spec 12 and returns the spec 13 and a log: processes become functions, the groups
  option workloads, actor elements actors (named ones roles), every arrow a connection (a service end written out to its
  endpoints and functions), allowed entries of the stored allow list without an arrow connections too, and every workflow a
  flow with the same keys and positions. Deterministic and idempotent; `isSpec12` tells the two apart.
- **`plugins[].appliesTo`** (spec 14.0.0): the elements a plugin applies to, `{ type, id, configuration? }`. The types are
  `service`, `event`, `database`, `cronJob`, `externalTool` and `field`. An empty list means no element.
- **`migrateSpec13To14(spec)`** writes out what the empty lists of a spec 13 meant. `migrateSpec(spec)` runs every step from
  12 on.
- The providers follow: `connectionProvider` (`connect`, `findByElement`, `canDelete` naming the flows, `deleteByElement`),
  `flowProvider` (`draw`, `erase`) and `functionProvider`. Deleting an element deletes its connections and its nodes.

## Databases (spec 9.5.0)

- `databases` is an optional record `{ name, description? }`.
  A database name is also a folder name, a Kubernetes object name and a Postgres name (2-63 chars, `[a-z][a-z0-9-]*`).
- Spec 9.16.0: optional `externalTools` (`{ name, description? }`, a tool we only run). Spec 11.0.0: a bucket is an `externalTool` with a plugin
  installed on it; a connection into a tool carries no `access`, the plugin configuration decides.
- Spec 12.0.0: every table column carries a required `id`; `foreignKeys[]` use `columnIds` and `targetColumnIds`, `indexes[].columns[]` use `columnId`. `findColumn`, `resolveColumnName`, `listColumnNames` and `primaryKeyIdsOf` read them.
- Spec 12.1.0: `endpointResponseDataTypeAssociations[].dataTypeId` is optional. A response without it answers without a body (204, a redirect); it is no array.

## Tables (spec 9.4.0, owner changed in 9.5.0)

Tables are the database model. Data types stay DTOs, the API contract, and never become tables on their own.
Since 9.5.0 a table belongs to a database (`databaseId`). Connections show which services use it.

- `columns[]`: `{ id, name, type, nullable?, listType?, primaryKey?, default?, description? }`.
  `id` is required (12.0.0), unique in the table and stays when the column is renamed.
  `listType` names a list type a persistence plugin offers (`<pluginId>/<id>`). The spec only checks its form. A column holds a list only if an installed plugin offers one; otherwise a list is a table of its own.
  Names are unquoted PostgreSQL identifiers. The first character is a lower-case letter or an underscore.
  After that come letters, digits and underscores, 63 characters at most
  (postgresql.org/docs/current/sql-syntax-lexical.html, read 2026-10-30).
  `type` is one of `COLUMN_TYPES`.
  The primary key is every column with `primaryKey`, in column order. There must be at least one, and it is never nullable.
- `foreignKeys[]`: `{ columnIds, targetTableId, targetColumnIds, onDelete? }`.
  `targetColumnIds` is the whole primary key of the target, in order. An index column is `{ columnId, direction? }`. Column count and types must match.
- **A foreign key into another database's table is a logical reference** (`isLogicalReference`).
  It has no constraint, so it has no `onDelete`.
  PostgreSQL reaches one database per connection (postgresql.org/docs/current/manage-ag-overview.html, read 2026-10-30).
- `tables` is optional. Absent means none. Tables supersede the relations below.

## Relations (spec 9.3.0, project-specification-ts#15)

A relation is its own object in `relations`. It is not a field with a type reference.
It belongs to exactly one service (`serviceId`). The ER diagram is per service.
Every service has its own database, and a foreign key cannot cross that boundary. Across services, keep an ID field.

- Each relation has two ends `{ dataTypeId, fieldName, optional? }`. `fieldName` is the navigation field on that type.
  `one-to-many` reads from → to: one `from`, many `to`.
  The foreign key lives on `to`, also for `one-to-one`.
  The spec stores no foreign-key field. Generators derive it.
- `onDelete`: `Cascade`, `Restrict`, `NoAction`, `SetNull`.
  Absent means the generator's default (Prisma: `Restrict` for a required relation, `SetNull` for an optional one).
  `SetDefault` is left out. MySQL/InnoDB does not support it, and it needs a database default.
  `SetNull` needs an optional `to` end.
  many-to-many takes no `onDelete` (Prisma: no referential actions on implicit m:n).
  Source: prisma.io/docs/orm/prisma-schema/data-model/relations/referential-actions, read 2026-10-24.
- **A field whose `dataTypeId` is a non-predefined type stays an embedded value.**
  It is rendered inline, for example as JSON. It is never a relation. A generator does not turn it into one.
- **Existing projects need no migration.** `relations` is optional. Absent means none.
  To turn an embedded field into a real relation, add the relation in the ER diagram and delete the field.
