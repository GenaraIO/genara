# genara-oss

It is one program with these services, each in the folder of its name below `src/`, and its routes start with that name:

- history-local: Records a change of the model as a version in history-db. The services of the local program call it directly, there is no message queue.
- history-service: The history of the model: every write of project-service is recorded as a version in history-db. Lists the feed, shows one version and restores an old state.
- local-service: What only this computer knows: the local plugins on disk and the folder of each project. It keeps both in local-db, apart from the model, so nothing of the installation travels with it.
- plugin-service: Proxy in front of the public plugin registry that genara.io operates. The genara-cli and the UI query catalog, artifacts and versions here and publish here. The service forwards to the registry.
- project-local: What only the local program needs of a project: finding it by its short name, changing that name, the folder new projects go to, and rendering into a folder of this computer with its runs.
- project-service: The specification of a project and its meta information: name, search, plugin installations, the live stream of changes, and every element (services, endpoints, data types, enums, events, functions, tables, collections, variables, external tools, databases, cron jobs, actors, connections, flows, workloads); writes to project-db.
- ui-service: Starts the website on localhost with genara studio and serves the frontend. The frontend calls the specification services directly, without an intermediate layer.

## What is there

Routes, status codes and the checks of path, query and body are generated: an invalid or unknown field answers 400.
`src/main.ts` listens on `PORT` (3000 without it) and on `HOST`, which is this machine only without it.
Write the logic in the services listed under Endpoints: every handler already calls its method there. A method nobody has
written is empty, and `bun run build` names those that still owe an answer. A service takes another one in its
constructor. The other files in `src/` are complete, the logic needs none of them.

## Run

This folder is one program of the project. From the project root, the folder that holds `services/`:

```sh
cd services/genara-oss
bun install
bun run build
bun run start:prod
bun run test         # src/**/*.test.ts, with bun:test
```

`bun run start:dev` runs with watch.

## Database

The service holds a Prisma client per database file, one model per table with the usual methods (`findMany`,
`findUnique`, `create`, `update`, `delete`, `count`) and types. Fields are named like the columns, relations like the
table they lead to: `include: { <table>: true }`, a second one to the same table `<table>_by_<column>`. Each client is
a class of this project that reads its address when it is created; the package `@prisma/client` holds no client here.
A query that breaks a `unique` column or a reference answers 409, an update or delete of a missing row 404;
the log of the server then names the query and the reason.

- history-db: the class `HistoryDbPrismaService` in `src/history-db.prisma.service.ts`, address in `HISTORY_DB_DATABASE_URL`. In a service `this.historyDbPrisma.<model>`, with the models `entityVersion`
- local-db: the class `LocalDbPrismaService` in `src/local-db.prisma.service.ts`, address in `LOCAL_DB_DATABASE_URL`. In a service `this.localDbPrisma.<model>`, with the models `localPlugin`, `projectFolder`, `projectSlug`
- project-db: the class `ProjectDbPrismaService` in `src/project-db.prisma.service.ts`, address in `PROJECT_DB_DATABASE_URL`. In a service `this.projectDbPrisma.<model>`, with the models named like the tables in camelCase, such as `actor`, `connection`, `cronJob`

The delete of a row others refer to answers 409. `on-delete=` at the column in the model changes it: `cascade` deletes those
rows too, `set-null` empties the column, which an optional one does without it.

`bun run start:prod` and `bun run test` migrate the file first, `node dist/src/main` and `bun test` do not;
`bun run db:migrate` does it alone. Change tables in the Genara model and pull: that writes the next migration. Leave `databases/` as it is. A relative path in the address counts
from this folder.

## Endpoints

The data types are those of the model, a class each in `src/dto/<name>.dto.ts` with the checks.

`src/history-local/record/record.service.ts`

- no route, no connection from outside reaches it: `record2(body: RecordHistory)` answers 201 with `RecordHistoryResult`. record a change of the model; the project-service calls this on every save

`src/history-service/feed/feed.service.ts`

- `GET /history-service/feed`: `listFeed(query: HistoryFeedQuery)` answers 200 with `HistoryListFeedResponse[]`. list the changes made to a project, newest first

`src/history-service/history/history.service.ts`

- `POST /history-service/:projectId/history/:entityType/:entityId/restore`: `restore(params: HistoryRestorePath, body: HistoryRestoreBody)` answers 200 with `HistoryRestoreResponse`. bring an element back to an earlier version; the restore is itself a new version

`src/history-service/version/version.service.ts`

- `GET /history-service/version`: `getVersion(query: HistoryVersionQuery)` answers 200 with `HistoryListVersionsResponse`. show one saved version of an element, with its state then

`src/history-service/versions/versions.service.ts`

- `GET /history-service/versions`: `listVersions(query: HistoryVersionsQuery)` answers 200 with `HistoryListVersionsResponse[]`. list the saved versions of one element of the model

`src/local-service/plugins/plugins.service.ts`

- `GET /local-service/plugins`: `listLocalPlugins()` answers 200. Internal. The locations of the local plugins on disk, from local-db.
- `POST /local-service/plugins`: `registerLocalPlugin()` answers 201. Internal. Remembers the location of a local plugin directory in local-db.

`src/plugin-service/artifacts/artifacts.service.ts`

- `GET /plugin-service/artifacts/:namespaceId/:name`: `artifactVersions(namespaceId: string, name: string)` answers 200. Auth: ext_authz (session or PAT). All published versions of a plugin with yank flag; the pin is namespaceId/name.
- no route, no connection from outside reaches it: `artifactMaintainer(namespaceId: string, name: string)` answers 200. Auth: ext_authz (session or PAT). Whether the person may maintain the plugin (withdraw right on the namespace, permission-service registry-may). The plugin page then shows the yank buttons.
- no route, no connection from outside reaches it: `updateArtifactVersion(namespaceId: string, name: string, version: string)` answers 200. Auth: ext_authz (session or PAT). Yanks a version or marks it as deprecated (deprecate); only whoever has withdraw on the namespace may do this. A yanked version keeps its pins but takes no new ones.
- `GET /plugin-service/artifacts/:namespaceId/:name/:version`: `artifact(params: ArtifactRef)` answers 200 with `ArtifactPackage`. One artifact of a version, found by its pin (namespaceId/name). Auth: ext_authz (session or PAT). Proxy: fetches the bundle from the public registry (genara-registry).

`src/plugin-service/catalog/catalog.service.ts`

- `GET /plugin-service/catalog`: `catalog2()` answers 200 with `PluginManifest[]`. Auth: ext_authz (session or PAT). Proxy: forwards to the public registry (genara-registry).

`src/plugin-service/contributions/contributions.service.ts`

- `GET /plugin-service/contributions`: `contributions2(query: ProjectRef)` answers 200 with `ContributionsResult`. Auth: ext_authz (session or PAT). Proxy: the contributions of the plugins of a project (types a plugin supplies to others) from the public registry.

`src/plugin-service/publish/publish.service.ts`

- `POST /plugin-service/publish`: `publish2(body: PublishArtifact)` answers 201 with `PublishedVersion`. Auth: ext_authz (session or PAT). Proxy: publishes to the public registry (genara-registry), which checks the right on the namespace.

`src/plugin-service/registry/registry.service.ts`

- no route, no connection from outside reaches it: `readRegistryStatus()` answers 200 with `RegistryStatus`. The address of the public registry this installation asks.

`src/project-local/by-slug/by-slug.service.ts`

- `GET /project-local/by-slug/:slug`: `resolveProjectSlug(slug: string)` answers 200 with `ProjectSlugRef`. The id of the project with this slug, for the pages of the web app.

`src/project-local/defaults/defaults.service.ts`

- `GET /project-local/defaults`: `readProjectDefaults()` answers 200 with `ProjectDefaults`. The folder new projects are placed in.

`src/project-local/export/export.service.ts`

- `POST /project-local/:projectId/export`: `startExport(projectId: string)` answers 201 with `string`. Renders the project into its folder on this computer and keeps the run.
- `POST /project-local/:projectId/export/instant`: `runInstantExport(projectId: string)` answers 200 with `string`. Renders the project and answers with the result at once.
- `GET /project-local/:projectId/export/plan`: `readRenderPlan(projectId: string)` answers 200 with `string`. What a render would write, change and delete; nothing is written.
- `GET /project-local/:projectId/export/runs`: `listExportRuns(projectId: string)` answers 200 with `RunRecord[]`. The render runs of the project, newest first.
- `GET /project-local/:projectId/export/runs/:runId`: `getExportRun(projectId: string, runId: string)` answers 200 with `RunRecord`. One render run.

`src/project-local/slug/slug.service.ts`

- `PUT /project-local/:projectId/slug`: `changeProjectSlug(projectId: string, body: ChangeProjectSlug)` answers 200 with `ProjectSlugRef`. Gives a project a new slug.

`src/project-local/slug-availability/slug-availability.service.ts`

- no route, no connection from outside reaches it: `checkSlugAvailability(projectId: string, query: SlugAvailabilityQuery)` answers 200 with `SlugAvailability`. say whether a slug is free for this project

`src/project-local/slugs/slugs.service.ts`

- `GET /project-local/slugs`: `listProjectSlugs()` answers 200 with `ProjectSlugRef[]`. The slug of every project, the ones in the trash with the slug they had.

`src/project-service/actors/actors.service.ts`

- `POST /project-service/:projectId/actors`: `createActor(projectId: string, body: CreateActor)` answers 201 with `ActorView`. create an actor: a role that callers hold

Connect it to what it may call. The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/actors`: `listActors(projectId: string)` answers 200 with `ActorView[]`. list the actors

World (anyone) and Signed in (anyone signed in) come with every project; the others are roles.
- `PATCH /project-service/:projectId/actors/:id`: `updateActor(projectId: string, id: string, body: UpdateActor)` answers 200 with `ActorView`. change an actor

World and Signed in keep their names. The change goes into the project history, so you can restore it.
- `DELETE /project-service/:projectId/actors/:id`: `deleteActor(projectId: string, id: string, query: DeleteQuery)` answers 200 with `SuccessResult`. delete an actor

With cascade and the planHash of its can-delete check, its connections go too. World and Signed in stay. The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/actors/:id`: `getActor(projectId: string, id: string)` answers 200 with `ActorView`. show an actor
- `GET /project-service/:projectId/actors/:id/can-delete`: `canDeleteActor(projectId: string, id: string)` answers 200 with `CanDelete`. check whether an actor can be deleted

Lists the connections and flows that still use it.

`src/project-service/changes/changes.service.ts`

- `GET /project-service/:projectId/changes/stream`: `changesStream(projectId: string)` answers 200. stream every saved change of a project as server-sent events

`src/project-service/collections/collections.service.ts`

- `GET /project-service/:projectId/collections`: `listCollections(projectId: string)` answers 200 with `CollectionView[]`. list the document collections
- `POST /project-service/:projectId/collections`: `createCollection(projectId: string, body: CreateCollection)` answers 201 with `CollectionView`. create a document collection

The change goes into the project history, so you can restore it.
- `PUT /project-service/:projectId/collections/:id`: `replaceCollection(projectId: string, id: string, body: ReplaceCollection)` answers 200 with `CollectionView`. replace a document collection with a new definition

The change goes into the project history, so you can restore it.
- `DELETE /project-service/:projectId/collections/:id`: `deleteCollection(projectId: string, id: string, query: DeleteQuery)` answers 200 with `CollectionView`. delete a document collection

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/collections/:id`: `getCollection(projectId: string, id: string)` answers 200 with `CollectionView`. show a document collection
- `GET /project-service/:projectId/collections/:id/can-delete`: `canDeleteCollection(projectId: string, id: string)` answers 200 with `CanDelete`. say whether a collection can be deleted, and what still uses it

`src/project-service/connections/connections.service.ts`

- `POST /project-service/:projectId/connections`: `createConnection(projectId: string, body: CreateConnection)` answers 200 with `CreateConnectionResult`. connect a caller to what it calls, reads or writes

A connection is the only thing that grants access. One that exists is found, a one-way pair given backwards is turned. The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/connections`: `listConnections(projectId: string, query: ConnectionQuery)` answers 200 with `ConnectionView[]`. list the connections of the project

Each with its two ends, the access toward a database and the flows that draw it.
- `GET /project-service/:projectId/connections/service-dependencies`: `serviceDependencies(projectId: string)` answers 200 with `ServiceDependency[]`. show which services depend on which

Derived from the connections between their endpoints and functions.
- `POST /project-service/:projectId/connections/set-many`: `setManyConnections(projectId: string, body: SetManyConnections, query: DeleteQuery)` answers 200 with `ConnectionSetManyView`. make, change and delete many connections in one save

All of them or none. Refused while flows draw one that is deleted, unless cascade and the planHash of the refusal come along. A changed access keeps the connection in its flows. The change goes into the project history, so you can restore it.
- `POST /project-service/:projectId/connections/revoke-all`: `revokeAllConnections(projectId: string, body: RevokeAllConnections, query: DeleteQuery)` answers 200 with `ConnectionRevokeAllView`. remove every connection from a caller to the endpoints and functions of a service

Refused while flows draw them, unless cascade and the planHash of the refusal come along. The change goes into the project history, so you can restore it.
- `POST /project-service/:projectId/connections/grant-all`: `grantAllConnections(projectId: string, body: GrantAllConnections)` answers 200 with `ConnectionGrantAllView`. connect a caller to every endpoint and function of a service

As the service is now: what it gets later is not granted. The change goes into the project history, so you can restore it.
- `DELETE /project-service/:projectId/connections/:id`: `deleteConnection(projectId: string, id: string, query: DeleteQuery)` answers 200 with `SuccessResult`. delete a connection

Its access ends. Refused while flows draw it, unless cascade and the planHash of its can-delete check come along. The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/connections/:id`: `getConnection(projectId: string, id: string)` answers 200 with `ConnectionView`. show a connection
- `GET /project-service/:projectId/connections/:id/can-delete`: `canDeleteConnection(projectId: string, id: string)` answers 200 with `CanDelete`. check whether a connection can be deleted

Lists the flows that draw it.

`src/project-service/cron-jobs/cron-jobs.service.ts`

- `POST /project-service/:projectId/cron-jobs`: `createCronJob(projectId: string, body: CreateCronJob)` answers 201 with `CronJobView`. create a cron job

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/cron-jobs`: `listCronJobs(projectId: string)` answers 200 with `CronJobView[]`. list the cron jobs
- `GET /project-service/:projectId/cron-jobs/:id`: `getCronJob(projectId: string, id: string)` answers 200 with `CronJobView`. show a cron job
- `PATCH /project-service/:projectId/cron-jobs/:id`: `updateCronJob(projectId: string, id: string, body: UpdateCronJob)` answers 200 with `CronJobView`. change a cron job

The change goes into the project history, so you can restore it.
- `DELETE /project-service/:projectId/cron-jobs/:id`: `deleteCronJob(projectId: string, id: string, query: DeleteQuery)` answers 200 with `SuccessResult`. delete a cron job

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/cron-jobs/:id/can-delete`: `canDeleteCronJob(projectId: string, id: string)` answers 200 with `CanDelete`. check whether a cron job can be deleted

Lists the connections, flows and plugins that still use it.

`src/project-service/data-types/data-types.service.ts`

- `POST /project-service/:projectId/data-types`: `createDataType(projectId: string, body: CreateDataType)` answers 201 with `DataTypeView`. create a data type

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/data-types`: `listDataTypes(projectId: string)` answers 200 with `DataTypeView[]`. list the data types, with their fields
- `GET /project-service/:projectId/data-types/references`: `dataTypeReferences(projectId: string)` answers 200 with `DataTypeUsage[]`. show where each data type is used
- `GET /project-service/:projectId/data-types/:id`: `getDataType(projectId: string, id: string)` answers 200 with `DataTypeView`. show a data type
- `DELETE /project-service/:projectId/data-types/:id`: `deleteDataType(projectId: string, id: string, query: DeleteQuery)` answers 200 with `SuccessResult`. delete a data type

The change goes into the project history, so you can restore it.
- `PATCH /project-service/:projectId/data-types/:id`: `updateDataType(projectId: string, id: string, body: UpdateDataType)` answers 200 with `DataTypeView`. change a data type

The fields you pass replace its field list. The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/data-types/:id/can-delete`: `canDeleteDataType(projectId: string, id: string)` answers 200 with `CanDelete`. check whether a data type can be deleted

Lists what still uses it.

`src/project-service/databases/databases.service.ts`

- `GET /project-service/:projectId/databases`: `listDatabases(projectId: string)` answers 200 with `DatabaseView[]`. list the databases

With kind, engine and who reads or writes each, as the connections give it.
- `POST /project-service/:projectId/databases`: `createDatabase(projectId: string, body: CreateDatabase)` answers 201 with `DatabaseView`. create a database

Kind relational, collection, keyvalue or vector. The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/databases/:id`: `getDatabase(projectId: string, id: string)` answers 200 with `DatabaseView`. show a database
- `DELETE /project-service/:projectId/databases/:id`: `deleteDatabase(projectId: string, id: string, query: DeleteQuery)` answers 200 with `DatabaseView`. delete a database

The change goes into the project history, so you can restore it.
- `PATCH /project-service/:projectId/databases/:id`: `updateDatabase(projectId: string, id: string, body: UpdateDatabase)` answers 200 with `DatabaseView`. change a database

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/databases/:id/can-delete`: `canDeleteDatabase(projectId: string, id: string)` answers 200 with `CanDelete`. say whether a database can be deleted, and what still uses it

`src/project-service/duplicate/duplicate.service.ts`

- `POST /project-service/:projectId/duplicate`: `duplicateProject(projectId: string, body: DuplicateProject)` answers 201 with `DuplicatedProject`. copy a project; the copy belongs to you

Owners and admins may copy a project. Choose whether flows, variables, the repository and the members come along.

`src/project-service/enums/enums.service.ts`

- `GET /project-service/:projectId/enums`: `listEnums(projectId: string)` answers 200 with `EnumView[]`. list the enums
- `POST /project-service/:projectId/enums`: `createEnum(projectId: string, body: CreateEnum)` answers 201 with `EnumView`. create an enum

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/enums/:id`: `getEnum(projectId: string, id: string)` answers 200 with `EnumView`. show an enum
- `DELETE /project-service/:projectId/enums/:id`: `deleteEnum(projectId: string, id: string)` answers 200 with `EnumView`. delete an enum

The change goes into the project history, so you can restore it.
- `PATCH /project-service/:projectId/enums/:id`: `updateEnum(projectId: string, id: string, body: UpdateEnum)` answers 200 with `EnumView`. change an enum

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/enums/:id/can-delete`: `canDeleteEnum(projectId: string, id: string)` answers 200 with `CanDelete`. check whether an enum can be deleted

Lists the fields and columns that still use it.

`src/project-service/events/events.service.ts`

- `POST /project-service/:projectId/events`: `createEvent(projectId: string, body: CreateEvent)` answers 201 with `EventView`. create an event

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/events`: `listEvents(projectId: string)` answers 200 with `EventView[]`. list the events
- `GET /project-service/:projectId/events/:id`: `getEvent(projectId: string, id: string)` answers 200 with `EventView`. show an event
- `DELETE /project-service/:projectId/events/:id`: `deleteEvent(projectId: string, id: string, query: DeleteQuery)` answers 200 with `SuccessResult`. delete an event

The change goes into the project history, so you can restore it.
- `PATCH /project-service/:projectId/events/:id`: `updateEvent(projectId: string, id: string, body: UpdateEvent)` answers 200 with `EventView`. change an event

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/events/:id/can-delete`: `canDeleteEvent(projectId: string, id: string)` answers 200 with `CanDelete`. check whether an event can be deleted

Lists what still uses it.

`src/project-service/external-tools/external-tools.service.ts`

- `GET /project-service/:projectId/external-tools`: `listExternalTools(projectId: string)` answers 200 with `ExternalToolView[]`. list the external tools
- `POST /project-service/:projectId/external-tools`: `createExternalTool(projectId: string, body: CreateExternalTool)` answers 201 with `ExternalToolView`. create an external tool

The change goes into the project history, so you can restore it.
- `DELETE /project-service/:projectId/external-tools/:id`: `deleteExternalTool(projectId: string, id: string)` answers 200 with `ExternalToolView`. delete an external tool

The change goes into the project history, so you can restore it.
- `PATCH /project-service/:projectId/external-tools/:id`: `updateExternalTool(projectId: string, id: string, body: UpdateExternalTool)` answers 200 with `ExternalToolView`. change an external tool

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/external-tools/:id`: `getExternalTool(projectId: string, id: string)` answers 200 with `ExternalToolView`. show an external tool
- `GET /project-service/:projectId/external-tools/:id/can-delete`: `canDeleteExternalTool(projectId: string, id: string)` answers 200 with `CanDelete`. What still points at an external tool, before it is deleted.

`src/project-service/flows/flows.service.ts`

- `GET /project-service/:projectId/flows`: `listFlows(projectId: string)` answers 200 with `FlowView[]`. list the flows
- `POST /project-service/:projectId/flows`: `createFlow(projectId: string, body: CreateFlow)` answers 201 with `FlowView`. create a flow

A flow is a view: it draws connections, it grants nothing. The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/flows/palette`: `flowPalette(projectId: string)` answers 200 with `FlowPaletteView`. list what a node of a flow can show: endpoints, functions, events, cron jobs, databases, tools and actors
- `PATCH /project-service/:projectId/flows/:id`: `updateFlow(projectId: string, id: string, body: UpdateFlow)` answers 200 with `FlowView`. rename a flow or change its description

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/flows/:id`: `getFlow(projectId: string, id: string)` answers 200 with `FlowView`. show a flow

Its nodes and the edges between them, each edge with its connection.
- `DELETE /project-service/:projectId/flows/:id`: `deleteFlow(projectId: string, id: string)` answers 200 with `SuccessResult`. delete a flow

Its connections stay. The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/flows/:id/canvas`: `getFlowCanvas(projectId: string, id: string)` answers 200 with `FlowCanvasView`. show the canvas of a flow

As JSON, with the version a save must name.
- `PUT /project-service/:projectId/flows/:id/canvas`: `saveFlowCanvas(projectId: string, id: string, body: FlowCanvas)` answers 200 with `SavedFlowCanvas`. save the canvas of a flow

An edge between two nodes without a connection creates it. Name the version you read; if someone saved in between, it is refused. The change goes into the project history, so you can restore it.
- `POST /project-service/:projectId/flows/:id/layout`: `layoutFlow(projectId: string, id: string)` answers 200 with `FlowLayoutView`. place the nodes of a flow anew, layer by layer

The change goes into the project history, so you can restore it.
- `POST /project-service/:projectId/flows/:id/connections`: `addFlowConnection(projectId: string, id: string, body: FlowConnection)` answers 200 with `FlowConnectionsView`. draw a connection on a flow

By its id, or by its two ends: a pair without a connection gets one. The change goes into the project history, so you can restore it.
- `DELETE /project-service/:projectId/flows/:id/connections/:connectionId`: `removeFlowConnection(projectId: string, id: string, connectionId: string)` answers 200 with `FlowConnectionsView`. take a connection off a flow

The connection stays, and with it the access it grants. The change goes into the project history, so you can restore it.

`src/project-service/functions/functions.service.ts`

- `GET /project-service/:projectId/functions`: `listFunctions(projectId: string, query: FunctionQuery)` answers 200 with `FunctionView[]`. list the functions, of every service or of one
- `POST /project-service/:projectId/functions`: `createFunction(projectId: string, body: CreateFunction)` answers 201 with `FunctionView`. create a function

Code of a service that others may call, with the data type it takes and the one it returns. The change goes into the project history, so you can restore it.
- `PATCH /project-service/:projectId/functions/:id`: `updateFunction(projectId: string, id: string, body: UpdateFunction)` answers 200 with `FunctionView`. change a function

The change goes into the project history, so you can restore it.
- `DELETE /project-service/:projectId/functions/:id`: `deleteFunction(projectId: string, id: string, query: DeleteQuery)` answers 200 with `SuccessResult`. delete a function

With cascade and the planHash of its can-delete check, its connections go too. The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/functions/:id`: `getFunction(projectId: string, id: string)` answers 200 with `FunctionView`. show a function
- `GET /project-service/:projectId/functions/:id/can-delete`: `canDeleteFunction(projectId: string, id: string)` answers 200 with `CanDelete`. check whether a function can be deleted

Lists the connections and flows that still use it.

`src/project-service/graph/graph.service.ts`

- `GET /project-service/:projectId/graph`: `getProjectGraph(projectId: string)` answers 200 with `ProjectGraphResponse`. show the whole project as one graph

Everything a render reads, in one answer.

`src/project-service/plugins/plugins.service.ts`

- `GET /project-service/:projectId/plugins`: `pluginsOverview(projectId: string)` answers 200 with `StoredInstallation[]`. list the plugins installed in the project

With version, options and the services it renders. The plugins there are to install: `genara plugin list`.
- `DELETE /project-service/:projectId/plugins/:namespace/:name`: `removePlugin(params: PluginParams, query: RemovePluginQuery)` answers 200 with `RemovedPlugin`. remove a plugin from the project

Its settings go with it, and so do the plugins that build on it, except those named with keep.
- `PATCH /project-service/:projectId/plugins/:namespace/:name`: `updatePlugin(params: PluginParams, body: UpdatePlugin)` answers 200 with `PluginInstallation`. install or configure a plugin in the project

Version, options and scope.

`src/project-service/predefined-data-types/predefined-data-types.service.ts`

- `GET /project-service/predefined-data-types`: `predefinedDataTypes2()` answers 200 with `PredefinedDataType[]`. list the built-in field types (STRING, INTEGER …)

`src/project-service/purge/purge.service.ts`

- `DELETE /project-service/:projectId/purge`: `purgeProject(projectId: string)` answers 200 with `PurgedProject`. delete a project from the trash for good

This cannot be undone.

`src/project-service/restore/restore.service.ts`

- `POST /project-service/:projectId/restore`: `restoreProject(projectId: string)` answers 201. restore a project from the trash

`src/project-service/rule-sets/rule-sets.service.ts`

- `GET /project-service/:projectId/rule-sets`: `listRuleSets(projectId: string)` answers 200 with `RuleSetView[]`. list the rule sets
- `POST /project-service/:projectId/rule-sets`: `createRuleSet(projectId: string, body: CreateRuleSet)` answers 201 with `RuleSetView`. create a rule set: constraints for fields of one type
- `GET /project-service/:projectId/rule-sets/:id`: `getRuleSet(projectId: string, id: string)` answers 200 with `RuleSetView`. One rule set with the fields that use it.
- `DELETE /project-service/:projectId/rule-sets/:id`: `deleteRuleSet(projectId: string, id: string)` answers 204 with `string`. delete a rule set
- `PATCH /project-service/:projectId/rule-sets/:id`: `updateRuleSet(projectId: string, id: string, body: UpdateRuleSet)` answers 200 with `RuleSetView`. change a rule set
- `GET /project-service/:projectId/rule-sets/:id/can-delete`: `canDeleteRuleSet(projectId: string, id: string)` answers 200 with `CanDelete`. say whether a rule set can be deleted, and which fields use it
- `POST /project-service/:projectId/rule-sets/:id/fields`: `attachRuleSetFields(projectId: string, id: string, body: AttachRuleSetFields)` answers 200 with `RuleSetFieldsView`. apply a rule set to fields of data types
- `DELETE /project-service/:projectId/rule-sets/:id/fields/:fieldId`: `detachRuleSetField(projectId: string, id: string, fieldId: string)` answers 200 with `RuleSetFieldsView`. take a rule set off a field

`src/project-service/search/search.service.ts`

- `GET /project-service/:projectId/search`: `search2(projectId: string, query: SearchQuery)` answers 200 with `SearchResult[]`. search the names of everything in a project

`src/project-service/services/services.service.ts`

- `POST /project-service/:projectId/services`: `createService(projectId: string, body: CreateService)` answers 201 with `ServiceView`. create a service

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/services`: `listServices(projectId: string)` answers 200 with `ServiceView[]`. list the services
- `DELETE /project-service/:projectId/services/:id`: `deleteService(projectId: string, id: string, query: DeleteQuery)` answers 200 with `SuccessResult`. delete a service

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/services/:id`: `getService(projectId: string, id: string)` answers 200 with `ServiceView`. show a service
- `PATCH /project-service/:projectId/services/:id`: `updateService(projectId: string, id: string, body: UpdateService)` answers 200 with `ServiceView`. change a service

The change goes into the project history, so you can restore it.
- `POST /project-service/:projectId/services/:id/duplicate`: `duplicateService(projectId: string, id: string)` answers 201 with `ServiceDuplicateView`. copy a service with its endpoints and functions
- `GET /project-service/:projectId/services/:serviceId/endpoints`: `listEndpoints(projectId: string, serviceId: string)` answers 200 with `EndpointView[]`. list the endpoints of a service
- `POST /project-service/:projectId/services/:serviceId/endpoints`: `createEndpoint(projectId: string, serviceId: string, body: CreateEndpoint)` answers 201 with `EndpointView`. create an endpoint

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/services/:id/can-delete`: `canDeleteService(projectId: string, id: string)` answers 200 with `CanDelete`. check whether a service can be deleted

Lists what still uses it.
- `DELETE /project-service/:projectId/services/:serviceId/endpoints/:id`: `deleteEndpoint(projectId: string, serviceId: string, id: string, query: DeleteQuery)` answers 200 with `SuccessResult`. delete an endpoint

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/services/:serviceId/endpoints/:id`: `getEndpoint(projectId: string, serviceId: string, id: string)` answers 200 with `EndpointView`. show an endpoint
- `PATCH /project-service/:projectId/services/:serviceId/endpoints/:id`: `updateEndpoint(projectId: string, serviceId: string, id: string, body: UpdateEndpoint)` answers 200 with `EndpointView`. change an endpoint

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/services/:serviceId/endpoints/:id/can-delete`: `canDeleteEndpoint(projectId: string, serviceId: string, id: string)` answers 200 with `CanDelete`. check whether an endpoint can be deleted

Lists what still uses it.
- `GET /project-service/:projectId/services/:serviceId/endpoints/:id/lineage`: `endpointLineage(projectId: string, serviceId: string, id: string)` answers 200 with `FlowView[]`. list the flows that show an endpoint

`src/project-service/tables/tables.service.ts`

- `GET /project-service/:projectId/tables`: `listTables(projectId: string)` answers 200 with `TableView[]`. list the tables
- `POST /project-service/:projectId/tables`: `createTable(projectId: string, body: CreateTable)` answers 201 with `TableView`. create a table

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/tables/design-hints`: `listTableDesignHints(projectId: string)` answers 200 with `DesignHint[]`. list design hints for the tables of the project, such as a missing index
- no route, no connection from outside reaches it: `checkTableDesignHints(projectId: string, body: DesignHintDraft)` answers 200 with `DesignHint[]`. list design hints for a table before it is saved
- `DELETE /project-service/:projectId/tables/:id`: `deleteTable(projectId: string, id: string, query: DeleteQuery)` answers 200 with `TableView`. delete a table

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/tables/:id`: `getTable(projectId: string, id: string)` answers 200 with `TableView`. show a table
- `PUT /project-service/:projectId/tables/:id`: `replaceTable(projectId: string, id: string, body: ReplaceTable)` answers 200 with `TableView`. replace a table with a new definition

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/tables/:id/can-delete`: `canDeleteTable(projectId: string, id: string)` answers 200 with `CanDelete`. say whether a table can be deleted, and what still uses it

`src/project-service/trash/trash.service.ts`

- `GET /project-service/trash`: `findTrash()` answers 200. list your deleted projects; they stay restorable for a while

`src/project-service/variables/variables.service.ts`

- `GET /project-service/:projectId/variables`: `listVariables(projectId: string)` answers 200 with `VariableView[]`. list the environment variables
- `POST /project-service/:projectId/variables`: `createVariable(projectId: string, body: CreateVariable)` answers 201 with `VariableView`. create an environment variable
- `POST /project-service/:projectId/variables/import`: `importVariables(projectId: string, body: ImportVariables)` answers 200 with `VariableImportView`. import environment variables from a .env file

Takes the names only, never the values.
- `GET /project-service/:projectId/variables/:id`: `getVariable(projectId: string, id: string)` answers 200 with `VariableView`. show an environment variable
- `DELETE /project-service/:projectId/variables/:id`: `deleteVariable(projectId: string, id: string)` answers 200 with `SuccessResult`. delete an environment variable
- `PATCH /project-service/:projectId/variables/:id`: `updateVariable(projectId: string, id: string, body: UpdateVariable)` answers 200 with `VariableView`. change an environment variable

`src/project-service/workloads/workloads.service.ts`

- `GET /project-service/:projectId/workloads`: `listWorkloads(projectId: string)` answers 200 with `WorkloadView[]`. list the workloads

A workload runs services together in one app: calls between them stay in the process.
- `POST /project-service/:projectId/workloads`: `createWorkload(projectId: string, body: CreateWorkload)` answers 201 with `WorkloadView`. create a workload: services that run together in one app

The change goes into the project history, so you can restore it.
- `GET /project-service/:projectId/workloads/:id`: `getWorkload(projectId: string, id: string)` answers 200 with `WorkloadView`. show a workload
- `PATCH /project-service/:projectId/workloads/:id`: `updateWorkload(projectId: string, id: string, body: UpdateWorkload)` answers 200 with `WorkloadView`. change a workload or its services

The change goes into the project history, so you can restore it.
- `DELETE /project-service/:projectId/workloads/:id`: `deleteWorkload(projectId: string, id: string)` answers 200 with `SuccessResult`. delete a workload

Its services stay and run on their own. The change goes into the project history, so you can restore it.

`src/project-service/project-service/project-service.service.ts`

- `POST /project-service`: `createProject(body: CreateProjectRequest)` answers 201 with `CreateProjectResponse`. create a project

Starts an empty project. The change goes into the project history, so you can restore it.
- `GET /project-service`: `findProjects(query: FindProject)` answers 200 with `FindProjectResponse`. list your projects
- `DELETE /project-service/:projectId`: `deleteProject(projectId: string)` answers 200 with `DeleteProjectResponse`. move a project to the trash

You can restore it for a while; after that it and its history are gone. A local project keeps its folder on disk.
- `PATCH /project-service/:projectId`: `updateProject(projectId: string, body: UpdateProjectRequest)` answers 200 with `UpdateProjectResponse`. rename a project or change its description
- `GET /project-service/:projectId`: `getProject(projectId: string)` answers 200 with `GetProjectResponse`. show a project

`src/ui-service/project/project.service.ts`

- `GET /ui-service/project/:projectSlug`: `showProject(projectSlug: string)` answers 200. Public on localhost. Page: overview of one project.
- `GET /ui-service/project/:projectSlug/data-types`: `listDataTypes(projectSlug: string)` answers 200. Public on localhost. Page: data types of a project.
- `GET /ui-service/project/:projectSlug/databases`: `listDatabases(projectSlug: string)` answers 200. Public on localhost. Page: databases of a project.
- `GET /ui-service/project/:projectSlug/deployment`: `showDeployment(projectSlug: string)` answers 200. Public on localhost. Page: deployment of a project.
- `GET /ui-service/project/:projectSlug/endpoints`: `listEndpoints(projectSlug: string)` answers 200. Public on localhost. Page: endpoints of a project.
- `GET /ui-service/project/:projectSlug/enums`: `listEnums(projectSlug: string)` answers 200. Public on localhost. Page: enums of a project.
- `GET /ui-service/project/:projectSlug/functions`: `listFunctions(projectSlug: string)` answers 200. Public on localhost. Page: functions of a project, with their input and output types.
- `GET /ui-service/project/:projectSlug/flows`: `listFlows(projectSlug: string)` answers 200. Public on localhost. Page: flows of a project.
- `GET /ui-service/project/:projectSlug/connections`: `showConnections(projectSlug: string)` answers 200. Public on localhost. Page: the workloads and external tools of a project as a graph, one line per pair that talks, with the calls and events behind it.
- `GET /ui-service/project/:projectSlug/events`: `listEvents(projectSlug: string)` answers 200. Public on localhost. Page: events of a project.
- `GET /ui-service/project/:projectSlug/export`: `showExport(projectSlug: string)` answers 200. Public on localhost. Page: render and export of a project.
- `GET /ui-service/project/:projectSlug/history`: `showHistory(projectSlug: string)` answers 200. Public on localhost. Page: change history of a project.
- `GET /ui-service/project/:projectSlug/infrastructure`: `showInfrastructure(projectSlug: string)` answers 200. Public on localhost. Page: infrastructure of a project.
- `GET /ui-service/project/:projectSlug/plugins`: `listPlugins(projectSlug: string)` answers 200. Public on localhost. Page: plugins of a project.
- `GET /ui-service/project/:projectSlug/services`: `listServices(projectSlug: string)` answers 200. Public on localhost. Page: services of a project.
- `GET /ui-service/project/:projectSlug/settings`: `showSettings(projectSlug: string)` answers 200. Public on localhost. Page: settings of a project.
- `GET /ui-service/project/:projectSlug/tools`: `listTools(projectSlug: string)` answers 200. Public on localhost. Page: external tools of a project.
- `GET /ui-service/project/:projectSlug/variables`: `listVariables(projectSlug: string)` answers 200. Public on localhost. Page: environment variables of a project.
- `GET /ui-service/project/:projectSlug/workloads`: `listWorkloads(projectSlug: string)` answers 200. Public on localhost. Page: workloads of a project, the services that run as one process.
- `GET /ui-service/project/:projectSlug/history/compare`: `compareHistory(projectSlug: string)` answers 200. Public on localhost. Page: compare two states of the history.
- `GET /ui-service/project/:projectSlug/variables/import`: `importVariables(projectSlug: string)` answers 200. Public on localhost. Page: import environment variables from a file.
- `GET /ui-service/project/:projectSlug/connections/access`: `showConnectionsAccess(projectSlug: string)` answers 200. Public on localhost. Page: who may call, read or start what, by caller, by receiver or as a matrix, for every kind of element. Changes are collected and saved together.
- `GET /ui-service/project/:projectSlug/connections/actors`: `showConnectionsActors(projectSlug: string)` answers 200. Public on localhost. Page: the actors of a project, who calls from outside: anyone, any signed-in caller or a role.
- `GET /ui-service/project/:projectSlug/flows/drafts/:draftId`: `showFlowDraft(projectSlug: string, draftId: string)` answers 200. A flow that is not saved yet, opened from a local draft.
- `GET /ui-service/project/:projectSlug/data-type/:dataTypeId`: `showDataType(projectSlug: string, dataTypeId: string)` answers 200. Public on localhost. Page: one data type with its fields.
- `GET /ui-service/project/:projectSlug/databases/:databaseId`: `showDatabase(projectSlug: string, databaseId: string)` answers 200. Public on localhost. Page: one database with its tables.
- `GET /ui-service/project/:projectSlug/history/:changeId`: `showChange(projectSlug: string, changeId: string)` answers 200. Public on localhost. Page: one change of the history.
- `GET /ui-service/project/:projectSlug/plugins/:pluginId`: `showPlugin(projectSlug: string, pluginId: string)` answers 200. Public on localhost. Page: one plugin of a project.
- `GET /ui-service/project/:projectSlug/services/:serviceId`: `showService(projectSlug: string, serviceId: string)` answers 200. Public on localhost. Page: one service with its endpoints.
- `GET /ui-service/project/:projectSlug/tools/:toolId`: `showTool(projectSlug: string, toolId: string)` answers 200. Public on localhost. Page: one external tool.
- `GET /ui-service/project/:projectSlug/variables/:variableKey`: `showVariable(projectSlug: string, variableKey: string)` answers 200. Public on localhost. Page: one environment variable.
- `GET /ui-service/project/:projectSlug/flows/:flowId`: `showFlow(projectSlug: string, flowId: string)` answers 200. Public on localhost. Page: one flow canvas.
- `GET /ui-service/project/:projectSlug/connections/:workloadId`: `showWorkloadConnections(projectSlug: string, workloadId: string)` answers 200. Page: one step into the connections graph. A workload shows its services and who they talk to; a service or external tool its endpoints, functions or operations with what calls them and what they use; an endpoint, function, tool operation, event, database, actor or cron job itself with who calls it and what it calls, for an event who sends it and who receives it. The flows that draw them can be lit, and cards can be moved; their places stay in the browser.

`src/ui-service/projects/projects.service.ts`

- `GET /ui-service/projects`: `listProjects()` answers 200. Public on localhost. Page: all projects of this installation.

`src/ui-service/ui-service/ui-service.service.ts`

- `GET /ui-service`: `serveWebsite()` answers 200. Public on localhost. Serves the start page of the frontend; started by the genara studio command.
