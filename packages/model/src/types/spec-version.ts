// The SCHEMA version a plugin's `engines.spec` range is checked against — not this package's
// npm version. 9.0.0 removed `repository`: the layout is the genara/monorepo-base plugin again.
// 9.1.0 added the optional `plugins[].serviceConfiguration`, 9.2.0 the `cronjob` workflow element,
// 9.3.0 the optional `relations` (project-specification-ts#15), 9.4.0 the optional `tables`. 9.5.0: tables belong
// to `databases`, workflows gain database/bucket elements with an access level on the arrow, access comes from arrows.
// 9.6.0: databases carry an optional engine (postgresql default, mongodb) and validation; MongoDB ones hold `collections`.
// 9.7.0: variable `kind` is plaintext | secret (was plaintext | masked); a secret carries no value.
// 9.8.0: optional `jobs`; a process belongs to exactly one service or job (`serviceId` or `jobId`).
// 9.9.0: optional `tables[].indexes`, indexes over own columns; a unique one is a constraint.
// 9.10.0: databases carry an optional `kind` (relational, collection, keyvalue, vector) that replaces `engine`; `plugins[].databaseIds` scopes a plugin to databases.
// 9.11.0: optional `plugins[].refinements`, the fields a plugin refines; the field itself stores its base type.
// 9.12.0: optional `plugins[].jobIds`, the jobs a plugin runs; the spec names no runtime, installing the plugin picks it.
// 9.13.0: variable `kind` gains `file` with an optional `fileName`; like a secret it carries no value, the deployment mounts it.
// 9.14.0: a table column loses `isArray` and gains an optional `listType`, a list type some persistence plugin offers; an old `isArray` is dropped on parse.
// 9.15.0: optional workflow element `service`, a whole service as the target of an arrow: an actor's arrow makes it public, another service's arrow allows that service to call it.
// 9.16.0: optional `externalTools` and the workflow element `externalTool`: a tool we only run, typed by the plugin installed on it, source and target of arrows.
// 9.17.0: optional `plugins[].toolIds`, the external tools a plugin is installed on; absent or empty means none.
// 9.18.0: optional `fields[].constraints`, library-neutral JSON Schema keywords a validator plugin renders.
// 9.19.0: a plugin id may be a namespace path (genara/zod) or, at rest, a namespace id and the name; reverse-DNS stays valid until the cut.
// 9.20.0: optional `enums` (named values, string or number) and `enumId`/`enumValues` on `tables[].columns[]` and `fields[]`.
// 9.21.0: optional `enumId`/`enumValues` on `collections[].fields[]`, nested fields included.
// 9.22.0: optional `derivations[].position`, the priority of a type's bases, and `fields[].inheritedFrom`: every type carries its inherited fields as copies.
// 9.23.0: optional `ruleSets`, named field rules for one field type, and `fields[].ruleSetId`; the field's `constraints` already hold the set's rules.
// 9.24.0: `accessControlAllowList[].actorType` gains ROLE, a role name from the caller's token claim; it has no serviceId.
// 9.25.0: actorType AUTHENTICATED, any caller with a valid token, actorRef "*"; with `allowed: false` it is the deny-all marker: protected, nobody granted.
// 9.26.0: `fields[].constraints` gains the formats date-time, date, time, ipv4, ipv6, hostname and the text checks startsWith, endsWith, includes.
// 9.27.0: optional `fields[].isNullable` (the value may be null, apart from may be absent), the column type `float8`,
// and a DATE field may carry `format: "date"`, a date without a time of day.
// 9.28.0: optional `services[].baseUrl`, the service's base path (leading slash, up to 200 characters).
// 10.0.0: a major, on purpose and breaking. The `job` is now a `cronJob`: a schedule (`schedule`, `timezone`) with no workload of its own.
// The workflow element `cronJob` points at one by `cronJobId`; its arrows to processes make the relation n:m. A process always runs on exactly one
// service: `jobId` is gone and `serviceId` is required. The old `cronjob` element (schedule inside the element) and the job-process endpoint rule are gone;
// `plugins[].jobIds` is `cronJobIds`. A major locks out every
// plugin's engines.spec and, with binding pins, every existing export; here that was accepted (decision 2026-11-22).
// 11.0.0: a major, on purpose and breaking. `buckets` and the workflow element `bucket` are gone: a bucket is an `externalTool` with a plugin
// installed on it (`plugins[].toolIds`). An arrow into a tool carries no access level, that is the plugin's configuration. Only an arrow into a
// database carries one. Locks out every plugin's engines.spec ^10 and every existing export (decision 2026-11-23).
// 12.0.0: a major, on purpose and breaking. Every table column carries a required `id`. A foreign key names its columns by `columnIds` and
// `targetColumnIds`, an index column by `columnId`: a rename of a column is one field and changes no reference. Locks out every plugin's
// engines.spec ^11 and every existing export (decision 2026-11-25).
// 12.1.0: `endpointResponseDataTypeAssociations[].dataTypeId` is optional: a response without it answers without a body (204, a redirect).
// 13.0.0: a major, on purpose and breaking. One graph of connections holds all access: `connections` (an id derived from the two
// ends, connectionIdOf), `flows` (were `workflows`) only reference them, nodes and edges instead of elements and connectors.
// A service is never the end of a connection: endpoints and functions are. `functions` (were `processes`, same ids) carry an
// optional input and output type. `actors` (public, authenticated, role) and `workloads` (were the `groups` option of
// genara/nestjs and genara/commander) are part of the model. `accessControlAllowList` is gone, derived from the connections;
// its deny-all marker is the default now: only a connection lets a caller in, World makes an endpoint public. migrateSpec12To13 reads a spec 12. Locks out every plugin's engines.spec ^12
// and every existing export (docs/design/connections.md, decision 2026-12-24).
// 14.0.0: a major, on purpose and breaking. A plugin names the elements it applies to in `plugins[].appliesTo`, each by `type` and `id` with
// an optional `configuration` of its own. Gone are `serviceIds`, `databaseIds`, `cronJobIds`, `toolIds`, `serviceConfiguration`, `refinements`
// and `enabled`: an entry is an installed plugin, and an empty list means no element, never all. migrateSpec13To14 writes out what an empty
// list meant. Locks out every plugin's engines.spec ^13 and every existing export (docs/design/applies-to.md, decision 2026-12-27).
export const SPEC_VERSION = "14.0.0";
