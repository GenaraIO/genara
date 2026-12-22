# genara-project-spec-ts

## Fields

Fields are uniquely identified by providing a name and a Datatype it belongs to.
How ever how to handle that when its derived?

## Services (spec 9.28.0)

- A service may carry an optional `baseUrl`, its base path (leading slash, up to 200 characters, for example `/api/orders`). Plugins may read it; none does yet.

## Databases and access (spec 9.5.0)

- `databases` is an optional record `{ name, description? }`.
  A database name is also a folder name, a Kubernetes object name and a Postgres name (2-63 chars, `[a-z][a-z0-9-]*`).
- Workflows gain the element `database` (`databaseId`).
- Spec 9.15.0: the element `service` (`serviceId`) is a whole service as the target of an arrow. An actor's arrow makes the service public, another service's arrow allows that service to call it. `effectiveAccess` returns these as `wholeCalls`.
- Spec 9.16.0: optional `externalTools` (`{ name, description? }`, a tool we only run) and the element `externalTool` (`toolId`, optional `endpointKey` of an endpoint its plugin declares). It is the source and the target of arrows. `effectiveAccess` returns the arrows into a tool as `toolTargets` and a tool's calls as `toolCalls`; an element whose tool is gone is a workflow issue.
- Spec 9.17.0: optional `plugins[].toolIds`, the external tools a plugin is installed on.
  An arrow into one carries `access: "read" | "readwrite"`. Unset means `readwrite`. On any other arrow, the spec refuses `access`.
- Spec 11.0.0: `buckets` and the element `bucket` are gone. A bucket is an `externalTool` with a plugin installed on it. An arrow into a tool carries no `access`; the plugin configuration decides who may do what.
- Spec 12.0.0: every table column carries a required `id`; `foreignKeys[]` use `columnIds` and `targetColumnIds`, `indexes[].columns[]` use `columnId`. `findColumn`, `resolveColumnName`, `listColumnNames` and `primaryKeyIdsOf` read them.
- Spec 12.1.0: `endpointResponseDataTypeAssociations[].dataTypeId` is optional. A response without it answers without a body (204, a redirect); it is no array.
- **The workflows are the source of access** (`effectiveAccess`).
  An arrow from a service's endpoint or process into a database grants its level.
  Several arrows for one pair count once, at the highest level.
  An arrow into another service's endpoint allows that call. An arrow from an actor allows the named actor.
  `accessControlAllowList` is the derived form of those calls.

## Canvas layout (package 19.5.0)

- `placeMissingPositions(canvas)` gives each workflow element without a `position` one. Its column comes from the arrows: a caller sits left of its callee. Its row lies below everything already drawn. An element with a position keeps it.
- `layeredLayout(ids, edges)` is the layout underneath (`COLUMN_WIDTH` 280, `ROW_HEIGHT` 160). Hosts use it instead of a copy of their own.

## Roles in the access list (spec 9.24.0)

- `accessControlAllowList[].actorType` is `SERVICE`, `NAMED_ACTOR` or `ROLE`.
- A `ROLE` entry names a role from the caller's token claim, e.g. `admin` or `order-manager`.
  Its `actorRef` is the role name: letters, digits, `_`, `-` and `.`, starting with a letter or digit (`rolePattern`).
  It has no `serviceId`.
- An endpoint with entries allows a caller whose identity matches a `SERVICE`/`NAMED_ACTOR` entry
  or whose token carries a role of a `ROLE` entry. Everything else is denied.
- Role entries are not network edges. Workflows never derive them.

## Authenticated callers and deny-all (spec 9.25.0)

- `actorType` `AUTHENTICATED` means any caller with a valid token. Its `actorRef` is always `"*"` (`AUTHENTICATED_ACTOR_REF`); it has no `serviceId`.
- An endpoint without allowed entries is public. A caller passes only through an entry with `allowed: true`.
- An entry with `allowed: false` grants and protects nothing, with one exception, the deny-all marker:
  an `AUTHENTICATED` entry with `allowed: false` (`isDenyAllEntry`). It protects the endpoint and grants nobody.
  Alone it closes the endpoint for every caller; next to allowed entries only those callers pass.
- An import writes the marker when it sees auth on a route but cannot read the rule; a person decides later.
- No new type was needed: the marker reuses `AUTHENTICATED` and `allowed`.

## Tables (spec 9.4.0, owner changed in 9.5.0)

Tables are the database model. Data types stay DTOs, the API contract, and never become tables on their own.
Since 9.5.0 a table belongs to a database (`databaseId`). Workflows show which services use it.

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
