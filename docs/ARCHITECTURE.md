# Genara OSS — architecture

Genara OSS: the local Genara. ui-service is the web app, Genara Studio (genara studio). The command line is the core genara with extensions, one service each: model-editor, extension-manager, render-sync, local-workspace and plugin-authoring. A command of the command line is an endpoint named after its words. project-service holds the model, history-service the history, plugin-service proxies the registry, local-service knows what exists only on this computer. Three SQLite files hold the data: project-db, history-db and local-db. The hosted platform is the project Genara SaaS.

_Generated from the specification; edits here are overwritten on the next export._

## Services

### extension-manager

The core program genara (@genara-io/cli) and the extensions installed with it: help, and genara extension list\|install\|uninstall\|upgrade. Every other word runs the extension that answers it, an executable genara-<word> on the PATH, the way kubectl runs its plugins.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| POST | `/completion` | CompletionArgs | — |
| POST | `/doctor` | — | — |
| POST | `/extension/install` | ExtensionInstallArgs | — |
| POST | `/extension/list` | ExtensionListArgs | — |
| POST | `/extension/uninstall` | ExtensionUninstallArgs | — |
| POST | `/extension/upgrade` | ExtensionUpgradeArgs | — |
| POST | `/help` | HelpArgs | — |
| POST | `/status` | — | — |
| POST | `/version` | — | — |

### history-local

Records a change of the model as a version in history-db. The services of the local program call it directly, there is no message queue.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| POST | `/record` | RecordHistory | 201 RecordHistoryResult |

### history-service

The history of the model: every write of project-service is recorded as a version in history-db. Lists the feed, shows one version and restores an old state.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| POST | `/:projectId/history/:entityType/:entityId/restore` | HistoryRestoreBody | 200 HistoryRestoreResponse |
| GET | `/feed` | — | 200 HistoryListFeedResponse[] |
| GET | `/version` | — | 200 HistoryListVersionsResponse |
| GET | `/versions` | — | 200 HistoryListVersionsResponse[] |

### local-service

What only this computer knows: the local plugins on disk and the folder of each project. It keeps both in local-db, apart from the model, so nothing of the installation travels with it.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| GET | `/plugins` | — | — |
| POST | `/plugins` | — | — |

### local-workspace

The extension @genara-io/local-workspace: projects on this computer, in the local database, and the web app on localhost. genara studio opens the web app, genara init creates a project; the hidden studio api, studio render-project and studio changes let the other extensions use the database.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| POST | `/init` | InitArgs | — |
| POST | `/studio` | StudioArgs | — |
| POST | `/studio/api` | — | — |
| POST | `/studio/changes` | StudioChangesArgs | — |
| POST | `/studio/render-project` | StudioRenderProjectArgs | — |

### model-editor

The extension @genara-io/model-editor: the model of a project from the terminal. genara model shows and applies it as lines, each resource has its own commands, genara install, uninstall and ls manage its plugins. A local project is reached through genara studio api, a cloud project on the platform.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| POST | `/install` | InstallArgs | — |
| POST | `/ls` | LsArgs | — |
| POST | `/model/add` | ModelLineArgs | — |
| POST | `/model/apply` | ModelApplyArgs | — |
| POST | `/model/connect` | ModelEndsArgs | — |
| POST | `/model/delete` | ModelLineArgs | — |
| POST | `/model/disconnect` | ModelDisconnectArgs | — |
| POST | `/model/show` | ModelShowArgs | — |
| POST | `/uninstall` | UninstallArgs | — |

### plugin-authoring

The extension @genara-io/plugin-authoring: building and shipping plugins. genara plugin dev renders a specification with the plugins in development, again on every change, and previews a declarative one; genara plugin list shows the catalog; genara plugin publish uploads a plugin, or every plugin of a folder, to the registry.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| POST | `/plugin/dev` | PluginDevArgs | — |
| POST | `/plugin/list` | PluginListArgs | — |
| POST | `/plugin/publish` | PublishArgs | — |
| POST | `/plugin/show` | PluginShowArgs | — |

### plugin-service

Proxy in front of the public plugin registry that genara.io operates. The genara-cli and the UI query catalog, artifacts and versions here and publish here. The service forwards to the registry.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| GET | `/artifacts/:namespaceId/:name` | — | — |
| GET | `/artifacts/:namespaceId/:name/:version` | — | 200 ArtifactPackage |
| PATCH | `/artifacts/:namespaceId/:name/:version` | — | — |
| GET | `/artifacts/:namespaceId/:name/maintainer` | — | — |
| GET | `/catalog` | — | 200 PluginManifest[] |
| GET | `/contributions` | — | 200 ContributionsResult |
| POST | `/publish` | PublishArtifact | 201 PublishedVersion |
| GET | `/registry/status` | — | 200 RegistryStatus |

### project-local

What only the local program needs of a project: finding it by its short name, changing that name, the folder new projects go to, and rendering into a folder of this computer with its runs.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| POST | `/:projectId/export` | — | 201 STRING |
| POST | `/:projectId/export/instant` | — | 200 STRING |
| GET | `/:projectId/export/plan` | — | 200 STRING |
| GET | `/:projectId/export/runs` | — | 200 RunRecord[] |
| GET | `/:projectId/export/runs/:runId` | — | 200 RunRecord |
| PUT | `/:projectId/slug` | ChangeProjectSlug | 200 GetProjectResponse |
| GET | `/by-slug/:slug` | — | 200 ProjectSlugRef |
| GET | `/defaults` | — | 200 ProjectDefaults |

### project-service

The specification of a project and its meta information: name, search, plugin installations, the live stream of changes, and every element (services, endpoints, data types, enums, events, functions, tables, collections, variables, external tools, databases, cron jobs, actors, connections, flows, workloads); writes to project-db.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| GET | `/` | — | 200 FindProjectResponse |
| POST | `/` | CreateProjectRequest | 201 CreateProjectResponse |
| DELETE | `/:projectId` | — | 200 DeleteProjectResponse |
| GET | `/:projectId` | — | 200 GetProjectResponse |
| PATCH | `/:projectId` | UpdateProjectRequest | 200 UpdateProjectResponse |
| GET | `/:projectId/actors` | — | 200 ActorView[] |
| POST | `/:projectId/actors` | CreateActor | 201 ActorView |
| DELETE | `/:projectId/actors/:id` | — | 200 SuccessResult |
| GET | `/:projectId/actors/:id` | — | 200 ActorView |
| PATCH | `/:projectId/actors/:id` | UpdateActor | 200 ActorView |
| GET | `/:projectId/actors/:id/can-delete` | — | 200 CanDelete |
| GET | `/:projectId/changes/stream` | — | — |
| GET | `/:projectId/collections` | — | 200 CollectionView[] |
| POST | `/:projectId/collections` | CreateCollection | 201 CollectionView |
| DELETE | `/:projectId/collections/:id` | — | 200 CollectionView |
| GET | `/:projectId/collections/:id` | — | 200 CollectionView |
| PUT | `/:projectId/collections/:id` | ReplaceCollection | 200 CollectionView |
| GET | `/:projectId/collections/:id/can-delete` | — | 200 CanDelete |
| GET | `/:projectId/connections` | — | 200 ConnectionView[] |
| POST | `/:projectId/connections` | CreateConnection | 200 CreateConnectionResult, 201 CreateConnectionResult |
| DELETE | `/:projectId/connections/:id` | — | 200 SuccessResult |
| GET | `/:projectId/connections/:id` | — | 200 ConnectionView |
| GET | `/:projectId/connections/:id/can-delete` | — | 200 CanDelete |
| POST | `/:projectId/connections/grant-all` | GrantAllConnections | 200 ConnectionGrantAllView |
| POST | `/:projectId/connections/revoke-all` | RevokeAllConnections | 200 ConnectionRevokeAllView |
| GET | `/:projectId/connections/service-dependencies` | — | 200 ServiceDependency[] |
| POST | `/:projectId/connections/set-many` | SetManyConnections | 200 ConnectionSetManyView |
| GET | `/:projectId/cron-jobs` | — | 200 CronJobView[] |
| POST | `/:projectId/cron-jobs` | CreateCronJob | 201 CronJobView |
| DELETE | `/:projectId/cron-jobs/:id` | — | 200 SuccessResult |
| GET | `/:projectId/cron-jobs/:id` | — | 200 CronJobView |
| PATCH | `/:projectId/cron-jobs/:id` | UpdateCronJob | 200 CronJobView |
| GET | `/:projectId/cron-jobs/:id/can-delete` | — | 200 CanDelete |
| GET | `/:projectId/data-types` | — | 200 DataTypeView[] |
| POST | `/:projectId/data-types` | CreateDataType | 201 DataTypeView |
| DELETE | `/:projectId/data-types/:id` | — | 200 SuccessResult |
| GET | `/:projectId/data-types/:id` | — | 200 DataTypeView |
| PATCH | `/:projectId/data-types/:id` | UpdateDataType | 200 DataTypeView |
| GET | `/:projectId/data-types/:id/can-delete` | — | 200 CanDelete |
| GET | `/:projectId/data-types/references` | — | 200 DataTypeUsage[] |
| GET | `/:projectId/databases` | — | 200 DatabaseView[] |
| POST | `/:projectId/databases` | CreateDatabase | 201 DatabaseView |
| DELETE | `/:projectId/databases/:id` | — | 200 DatabaseView |
| GET | `/:projectId/databases/:id` | — | 200 DatabaseView |
| PATCH | `/:projectId/databases/:id` | UpdateDatabase | 200 DatabaseView |
| GET | `/:projectId/databases/:id/can-delete` | — | 200 CanDelete |
| POST | `/:projectId/duplicate` | DuplicateProject | 201 DuplicatedProject |
| GET | `/:projectId/enums` | — | 200 EnumView[] |
| POST | `/:projectId/enums` | CreateEnum | 201 EnumView |
| DELETE | `/:projectId/enums/:id` | — | 200 EnumView |
| GET | `/:projectId/enums/:id` | — | 200 EnumView |
| PATCH | `/:projectId/enums/:id` | UpdateEnum | 200 EnumView |
| GET | `/:projectId/enums/:id/can-delete` | — | 200 CanDelete |
| GET | `/:projectId/events` | — | 200 EventView[] |
| POST | `/:projectId/events` | CreateEvent | 201 EventView |
| DELETE | `/:projectId/events/:id` | — | 200 SuccessResult |
| GET | `/:projectId/events/:id` | — | 200 EventView |
| PATCH | `/:projectId/events/:id` | UpdateEvent | 200 EventView |
| GET | `/:projectId/events/:id/can-delete` | — | 200 CanDelete |
| GET | `/:projectId/external-tools` | — | 200 ExternalToolView[] |
| POST | `/:projectId/external-tools` | CreateExternalTool | 201 ExternalToolView |
| DELETE | `/:projectId/external-tools/:id` | — | 200 ExternalToolView |
| GET | `/:projectId/external-tools/:id` | — | 200 ExternalToolView |
| PATCH | `/:projectId/external-tools/:id` | UpdateExternalTool | 200 ExternalToolView |
| GET | `/:projectId/external-tools/:id/can-delete` | — | 200 CanDelete |
| GET | `/:projectId/flows` | — | 200 FlowView[] |
| POST | `/:projectId/flows` | CreateFlow | 201 FlowView |
| DELETE | `/:projectId/flows/:id` | — | 200 SuccessResult |
| GET | `/:projectId/flows/:id` | — | 200 FlowView |
| PATCH | `/:projectId/flows/:id` | UpdateFlow | 200 FlowView |
| GET | `/:projectId/flows/:id/canvas` | — | 200 FlowCanvasView |
| PUT | `/:projectId/flows/:id/canvas` | FlowCanvas | 200 SavedFlowCanvas |
| POST | `/:projectId/flows/:id/connections` | FlowConnection | 200 FlowConnectionsView |
| DELETE | `/:projectId/flows/:id/connections/:connectionId` | — | 200 FlowConnectionsView |
| POST | `/:projectId/flows/:id/layout` | — | 200 FlowLayoutView |
| GET | `/:projectId/flows/palette` | — | 200 FlowPaletteView |
| GET | `/:projectId/functions` | — | 200 FunctionView[] |
| POST | `/:projectId/functions` | CreateFunction | 201 FunctionView |
| DELETE | `/:projectId/functions/:id` | — | 200 SuccessResult |
| GET | `/:projectId/functions/:id` | — | 200 FunctionView |
| PATCH | `/:projectId/functions/:id` | UpdateFunction | 200 FunctionView |
| GET | `/:projectId/functions/:id/can-delete` | — | 200 CanDelete |
| GET | `/:projectId/graph` | — | 200 ProjectGraphResponse |
| GET | `/:projectId/plugins` | — | 200 StoredInstallation[] |
| DELETE | `/:projectId/plugins/:namespace/:name` | — | 200 RemovedPlugin |
| PATCH | `/:projectId/plugins/:namespace/:name` | UpdatePlugin | 200 PluginInstallation |
| DELETE | `/:projectId/purge` | — | 200 PurgedProject |
| POST | `/:projectId/restore` | — | — |
| GET | `/:projectId/rule-sets` | — | 200 RuleSetView[] |
| POST | `/:projectId/rule-sets` | CreateRuleSet | 201 RuleSetView |
| DELETE | `/:projectId/rule-sets/:id` | — | 204 STRING |
| GET | `/:projectId/rule-sets/:id` | — | 200 RuleSetView |
| PATCH | `/:projectId/rule-sets/:id` | UpdateRuleSet | 200 RuleSetView |
| GET | `/:projectId/rule-sets/:id/can-delete` | — | 200 CanDelete |
| POST | `/:projectId/rule-sets/:id/fields` | AttachRuleSetFields | 200 RuleSetFieldsView |
| DELETE | `/:projectId/rule-sets/:id/fields/:fieldId` | — | 200 RuleSetFieldsView |
| GET | `/:projectId/search` | — | 200 SearchResult[] |
| GET | `/:projectId/services` | — | 200 ServiceView[] |
| POST | `/:projectId/services` | CreateService | 201 ServiceView |
| DELETE | `/:projectId/services/:id` | — | 200 SuccessResult |
| GET | `/:projectId/services/:id` | — | 200 ServiceView |
| PATCH | `/:projectId/services/:id` | UpdateService | 200 ServiceView |
| GET | `/:projectId/services/:id/can-delete` | — | 200 CanDelete |
| POST | `/:projectId/services/:id/duplicate` | — | 201 ServiceDuplicateView |
| GET | `/:projectId/services/:serviceId/endpoints` | — | 200 EndpointView[] |
| POST | `/:projectId/services/:serviceId/endpoints` | CreateEndpoint | 201 EndpointView |
| DELETE | `/:projectId/services/:serviceId/endpoints/:id` | — | 200 SuccessResult |
| GET | `/:projectId/services/:serviceId/endpoints/:id` | — | 200 EndpointView |
| PATCH | `/:projectId/services/:serviceId/endpoints/:id` | UpdateEndpoint | 200 EndpointView |
| GET | `/:projectId/services/:serviceId/endpoints/:id/can-delete` | — | 200 CanDelete |
| GET | `/:projectId/services/:serviceId/endpoints/:id/lineage` | — | 200 FlowView[] |
| GET | `/:projectId/slug-availability` | — | 200 SlugAvailability |
| GET | `/:projectId/tables` | — | 200 TableView[] |
| POST | `/:projectId/tables` | CreateTable | 201 TableView |
| DELETE | `/:projectId/tables/:id` | — | 200 TableView |
| GET | `/:projectId/tables/:id` | — | 200 TableView |
| PUT | `/:projectId/tables/:id` | ReplaceTable | 200 TableView |
| GET | `/:projectId/tables/:id/can-delete` | — | 200 CanDelete |
| GET | `/:projectId/tables/design-hints` | — | 200 DesignHint[] |
| POST | `/:projectId/tables/design-hints` | DesignHintDraft | 200 DesignHint[] |
| GET | `/:projectId/variables` | — | 200 VariableView[] |
| POST | `/:projectId/variables` | CreateVariable | 201 VariableView |
| DELETE | `/:projectId/variables/:id` | — | 200 SuccessResult |
| GET | `/:projectId/variables/:id` | — | 200 VariableView |
| PATCH | `/:projectId/variables/:id` | UpdateVariable | 200 VariableView |
| POST | `/:projectId/variables/import` | ImportVariables | 200 VariableImportView |
| GET | `/:projectId/workloads` | — | 200 WorkloadView[] |
| POST | `/:projectId/workloads` | CreateWorkload | 201 WorkloadView |
| DELETE | `/:projectId/workloads/:id` | — | 200 SuccessResult |
| GET | `/:projectId/workloads/:id` | — | 200 WorkloadView |
| PATCH | `/:projectId/workloads/:id` | UpdateWorkload | 200 WorkloadView |
| GET | `/predefined-data-types` | — | 200 PredefinedDataType[] |
| GET | `/trash` | — | — |

### render-sync

The extension @genara-io/render-sync: the renders of a project in its folder. Sign in and link the folder to a platform project; genara pull renders it once and genara watch on every change, a cloud project on the platform, a local one through local-workspace; genara conflicts and genara resolve finish what a pull left open.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| POST | `/conflicts` | ConflictsArgs | — |
| POST | `/link` | LinkArgs | — |
| POST | `/login` | LoginArgs | — |
| POST | `/pull` | PullArgs | — |
| POST | `/resolve` | ResolveArgs | — |
| POST | `/watch` | — | — |

### ui-service

Starts the website on localhost with genara studio and serves the frontend. The frontend calls the specification services directly, without an intermediate layer.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| GET | `/` | — | — |
| GET | `/project/:projectSlug` | — | — |
| GET | `/project/:projectSlug/connections` | — | — |
| GET | `/project/:projectSlug/connections/:workloadId` | — | — |
| GET | `/project/:projectSlug/connections/access` | — | — |
| GET | `/project/:projectSlug/connections/actors` | — | — |
| GET | `/project/:projectSlug/data-type/:dataTypeId` | — | — |
| GET | `/project/:projectSlug/data-types` | — | — |
| GET | `/project/:projectSlug/databases` | — | — |
| GET | `/project/:projectSlug/databases/:databaseId` | — | — |
| GET | `/project/:projectSlug/deployment` | — | — |
| GET | `/project/:projectSlug/endpoints` | — | — |
| GET | `/project/:projectSlug/enums` | — | — |
| GET | `/project/:projectSlug/events` | — | — |
| GET | `/project/:projectSlug/export` | — | — |
| GET | `/project/:projectSlug/flows` | — | — |
| GET | `/project/:projectSlug/flows/:flowId` | — | — |
| GET | `/project/:projectSlug/flows/drafts/:draftId` | — | — |
| GET | `/project/:projectSlug/functions` | — | — |
| GET | `/project/:projectSlug/history` | — | — |
| GET | `/project/:projectSlug/history/:changeId` | — | — |
| GET | `/project/:projectSlug/history/compare` | — | — |
| GET | `/project/:projectSlug/infrastructure` | — | — |
| GET | `/project/:projectSlug/plugins` | — | — |
| GET | `/project/:projectSlug/plugins/:pluginId` | — | — |
| GET | `/project/:projectSlug/services` | — | — |
| GET | `/project/:projectSlug/services/:serviceId` | — | — |
| GET | `/project/:projectSlug/settings` | — | — |
| GET | `/project/:projectSlug/tools` | — | — |
| GET | `/project/:projectSlug/tools/:toolId` | — | — |
| GET | `/project/:projectSlug/variables` | — | — |
| GET | `/project/:projectSlug/variables/:variableKey` | — | — |
| GET | `/project/:projectSlug/variables/import` | — | — |
| GET | `/project/:projectSlug/workloads` | — | — |
| GET | `/projects` | — | — |

## Data types

### AccessView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| flows | AccessViewFlow[] | yes |
| level | STRING | yes |
| serviceId | STRING | yes |

### AccessViewFlow

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| id | STRING | yes |
| name | STRING | yes |

### ActorView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| builtIn | BOOLEAN | yes |
| createdAt | DATE | yes |
| description | STRING | yes |
| id | STRING | yes |
| identity | ActorViewIdentity | yes |
| name | STRING | yes |
| updatedAt | DATE | yes |

### ActorViewIdentity

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| kind | STRING | yes |
| role | STRING | no |

### AnyBundle

Return type, derived by the TypeScript compiler from services/plugin-service — files differ by bundle format

| Field | Type | Required |
| --- | --- | --- |
| dependencies | UNKNOWN | yes |
| devDependencies | UNKNOWN | yes |
| entry | STRING | no |
| files | UNKNOWN[] | yes |
| formatVersion | DOUBLE | yes |
| scripts | UNKNOWN | yes |

### ArtifactPackage

Return type, derived by the TypeScript compiler from services/plugin-service — response of GET /artifacts/:artifactId/:version

| Field | Type | Required |
| --- | --- | --- |
| bundle | AnyBundle | yes |
| manifest | ArtifactPackageManifest | yes |
| packageVersion | DOUBLE | yes |

### ArtifactPackageManifest

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| category | STRING | yes |
| configPathOptionKey | STRING | no |
| contributes | PluginContributes | no |
| description | STRING | yes |
| docsUrl | STRING | no |
| id | STRING | yes |
| name | STRING | yes |
| options | PluginOption[] | yes |
| ownedPaths | STRING[] | yes |
| rules | PluginRule[] | yes |
| vendor | STRING | yes |

### ArtifactRef

Source: services/plugin-service/src/dto/artifact-ref.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| name | STRING | yes |
| namespaceId | STRING | yes |
| version | STRING | yes |

### AttachRuleSetFields

what AttachRuleSetFields takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| fieldIds | STRING[] | yes |

### CanDelete

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| canDelete | BOOLEAN | yes |
| kept | ReferenceGroup[] | no |
| planHash | STRING | yes |
| references | ReferenceGroup[] | yes |

### ChangeProjectSlug

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| slug | STRING | yes |

### CollectionField

A field of a collection; an object holds fields of its own.

| Field | Type | Required |
| --- | --- | --- |
| default | STRING | no |
| enum | STRING[] | no |
| enumId | STRING | no |
| enumValues | UNKNOWN[] | no |
| fields | CollectionField[] | no |
| items | STRING | no |
| max | INTEGER | no |
| name | STRING | yes |
| optional | BOOLEAN | no |
| reference | FieldReference | no |
| type | STRING | yes |
| unique | BOOLEAN | no |

### CollectionIndex

An index of a collection.

| Field | Type | Required |
| --- | --- | --- |
| expireAfterSeconds | DOUBLE | no |
| keys | CollectionIndexKey[] | yes |
| kind | STRING | yes |
| name | STRING | yes |
| partial | BOOLEAN | no |

### CollectionIndexKey

A field of an index and its direction, 1 or -1.

| Field | Type | Required |
| --- | --- | --- |
| direction | INTEGER | yes |
| field | STRING | yes |

### CollectionView

A collection with its fields and indexes.

| Field | Type | Required |
| --- | --- | --- |
| createdAt | DATE | yes |
| databaseId | STRING | yes |
| dataTypeId | STRING | yes |
| description | STRING | yes |
| fields | CollectionField[] | yes |
| id | STRING | yes |
| indexes | CollectionIndex[] | yes |
| name | STRING | yes |
| timestamps | BOOLEAN | yes |
| updatedAt | DATE | yes |

### CompletionArgs

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| shell | STRING | yes |

### ConflictsArgs

The arguments of genara conflicts

| Field | Type | Required |
| --- | --- | --- |
| file | STRING | no |

### ConnectionGrantAllView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| connections | ConnectionView[] | yes |
| created | INTEGER | yes |
| existing | INTEGER | yes |
| removed | INTEGER | yes |

### ConnectionQuery

the filters of listConnections

| Field | Type | Required |
| --- | --- | --- |
| flow | STRING | no |
| of | STRING | no |
| unflowed | BOOLEAN | no |

### ConnectionRevokeAllView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| connections | ConnectionView[] | yes |
| created | INTEGER | yes |
| existing | INTEGER | yes |
| removed | INTEGER | yes |

### ConnectionSetManyView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| changed | INTEGER | yes |
| created | INTEGER | yes |
| removed | INTEGER | yes |

### ConnectionView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| access | STRING | no |
| createdAt | STRING | yes |
| flows | ConnectionViewFlow[] | yes |
| from | ElementRefView | yes |
| id | STRING | yes |
| to | ElementRefView | yes |
| updatedAt | STRING | yes |

### ConnectionViewFlow

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| id | STRING | yes |
| name | STRING | yes |

### ContributedFile

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| content | STRING | yes |
| path | STRING | yes |

### ContributionsResult

Return type, derived by the TypeScript compiler from services/plugin-service — response of GET /contributions

| Field | Type | Required |
| --- | --- | --- |
| dataTypes | ContributionsResultDataTypes[] | yes |
| declarations | ContributionsResultDeclarations[] | yes |
| enabledPluginIds | STRING[] | yes |
| plugins | PluginContributionEntry[] | yes |
| removePaths | STRING[] | yes |
| typeMappings | UNKNOWN | yes |

### ContributionsResultDataTypes

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| id | STRING | yes |
| label | STRING | yes |
| mappings | UNKNOWN | yes |
| semantics | STRING | yes |
| source | STRING | yes |

### ContributionsResultDeclarations

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| annotationImport | STRING | no |
| arrayAnnotation | STRING | no |
| arrayTemplate | STRING | no |
| emptyBody | STRING | yes |
| fieldLine | STRING | yes |
| footer | STRING | yes |
| header | STRING | yes |
| id | STRING | yes |
| imports | STRING[] | no |
| optionalAnnotation | STRING | no |
| optionalMarker | STRING | no |
| optionalTemplate | STRING | no |
| serviceIds | STRING[] | yes |
| strategy | STRING | yes |

### CreateActor

what createActor takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | yes |
| role | STRING | no |

### CreateCollection

what CreateCollection takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| databaseId | STRING | yes |
| dataTypeId | STRING | no |
| description | STRING | no |
| fields | CollectionField[] | yes |
| indexes | CollectionIndex[] | yes |
| name | STRING | yes |
| timestamps | BOOLEAN | yes |

### CreateConnection

what createConnection takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| access | STRING | no |
| flowId | STRING | no |
| from | ElementRef | yes |
| to | ElementRef | yes |

### CreateConnectionResult

The connection between the two elements, and whether this call made it.

| Field | Type | Required |
| --- | --- | --- |
| connection | ConnectionView | yes |
| created | BOOLEAN | yes |

### CreateCronJob

what CreateCronJob takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | yes |
| schedule | STRING | yes |
| timezone | STRING | no |

### CreateDatabase

what CreateDatabase takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| engine | STRING | no |
| kind | STRING | no |
| name | STRING | yes |
| validation | STRING | no |

### CreateDataType

Source: services/project-service/src/data-types/dto/create-data-type.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| baseTypeIds | STRING[] | no |
| declaration | CreateDataTypeDeclaration | no |
| declarationStyle | STRING | no |
| description | STRING | no |
| fields | CreateDataTypeFields[] | no |
| name | STRING | yes |

### CreateDataTypeDeclaration

Source: services/project-service/src/data-types/dto/create-data-type.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| kind | STRING | yes |
| pluginId | STRING | no |
| style | STRING | yes |

### CreateDataTypeFields

Source: services/project-service/src/data-types/dto/create-data-type.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| isArray | BOOLEAN | yes |
| isPredefined | BOOLEAN | no |
| isRequired | BOOLEAN | yes |
| name | STRING | yes |
| type | STRING | yes |
| typePlugin | STRING | no |

### CreateEndpoint

Source: services/project-service/src/endpoints/dto/create-endpoint.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| bodyDatatypeId | STRING | no |
| description | STRING | no |
| formDatatypeId | STRING | no |
| headerDatatypeId | STRING | no |
| method | STRING | no |
| name | STRING | yes |
| path | STRING | yes |
| pathParamDatatypeId | STRING | no |
| queryParamDatatypeId | STRING | no |
| responseBody | CreateEndpointResponseBody | no |
| responseDataTypes | CreateEndpointResponseDataTypes[] | no |

### CreateEndpointResponseBody

Source: services/project-service/src/endpoints/dto/create-endpoint.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| dataTypeId | STRING | no |

### CreateEndpointResponseDataTypes

Source: services/project-service/src/endpoints/dto/create-endpoint.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| dataTypeId | STRING | yes |
| httpStatusCode | DOUBLE | yes |
| isArray | BOOLEAN | no |

### CreateEnum

what CreateEnum takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| kind | STRING | yes |
| members | EnumMember[] | yes |
| name | STRING | yes |

### CreateEvent

Source: services/project-service/src/events/dto/create-event.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | yes |
| payloadDataTypeId | STRING | yes |

### CreateExternalTool

what CreateExternalTool takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | yes |

### CreateFlow

what createFlow takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | yes |

### CreateFunction

what createFunction takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| inputDataTypeId | STRING | no |
| name | STRING | yes |
| outputDataTypeId | STRING | no |
| serviceId | STRING | yes |

### CreateProjectRequest

Source: services/project-service/src/dto/create-project.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| architecture | STRING | no |
| description | STRING | no |
| name | STRING | yes |
| organizationId | STRING | no |
| slug | STRING | yes |
| template | STRING | no |

### CreateProjectResponse

Source: services/project-service/src/dto/create-project.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| architecture | STRING | yes |
| createdAt | STRING | yes |
| description | STRING | no |
| id | STRING | yes |
| name | STRING | yes |
| slug | STRING | yes |
| tags | STRING[] | yes |
| updatedAt | STRING | yes |

### CreateRuleSet

what CreateRuleSet takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| constraints | FieldConstraints | yes |
| description | STRING | no |
| fieldType | STRING | yes |
| name | STRING | yes |
| suggestFor | STRING[] | no |

### CreateService

Source: services/project-service/src/dto/create-service.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| baseUrl | STRING | no |
| description | STRING | no |
| name | STRING | yes |

### CreateTable

what CreateTable takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| columns | TableColumn[] | yes |
| databaseId | STRING | yes |
| description | STRING | no |
| foreignKeys | TableForeignKey[] | no |
| indexes | TableIndex[] | no |
| name | STRING | yes |

### CreateVariable

Source: services/project-service/src/variables/dto/create-variable.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| appliesToFutureServices | BOOLEAN | no |
| fileName | STRING | no |
| key | STRING | yes |
| kind | STRING | no |
| masked | BOOLEAN | no |
| overrides | UNKNOWN | no |
| serviceIds | STRING[] | no |
| value | STRING | no |

### CreateWorkload

what createWorkload takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | yes |
| serviceIds | STRING[] | yes |

### CronJobView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| createdAt | DATE | yes |
| description | STRING | yes |
| id | STRING | yes |
| name | STRING | yes |
| projectId | STRING | yes |
| schedule | STRING | yes |
| timezone | STRING | yes |
| updatedAt | DATE | yes |

### DatabaseView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| access | AccessView[] | yes |
| collections | INTEGER | no |
| createdAt | DATE | yes |
| description | STRING | yes |
| engine | STRING | no |
| id | STRING | yes |
| kind | STRING | yes |
| name | STRING | yes |
| tables | INTEGER | no |
| updatedAt | DATE | yes |
| validation | STRING | no |

### DataTypeContribution

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| id | STRING | yes |
| label | STRING | yes |
| mappings | UNKNOWN | yes |
| semantics | STRING | yes |

### DataTypeField

Source: services/project-service/src/data-types/dto/create-data-type.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| isArray | BOOLEAN | yes |
| isPredefined | BOOLEAN | no |
| isRequired | BOOLEAN | yes |
| name | STRING | yes |
| type | STRING | yes |
| typePlugin | STRING | no |

### DataTypeRecord

Return type, derived by the TypeScript compiler from services/project-service — one data type of the model

| Field | Type | Required |
| --- | --- | --- |
| createdAt | STRING | yes |
| declarationStyle | STRING | no |
| declarationStylePlugin | STRING | no |
| description | STRING | no |
| id | STRING | yes |
| name | STRING | yes |
| projectId | STRING | yes |
| updatedAt | STRING | yes |

### DataTypeUsage

Where one data type is used.

| Field | Type | Required |
| --- | --- | --- |
| dataTypeId | STRING | yes |
| usedBy | STRING[] | yes |

### DataTypeView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| baseTypeIds | STRING[] | yes |
| createdAt | DATE | yes |
| declarationStyle | STRING | yes |
| declarationStylePlugin | STRING | yes |
| description | STRING | yes |
| fields | DataTypeViewField[] | yes |
| id | STRING | yes |
| name | STRING | yes |
| projectId | STRING | yes |
| updatedAt | DATE | yes |

### DataTypeViewField

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| constraints | FieldConstraints | yes |
| createdAt | DATE | yes |
| dataTypeId | STRING | yes |
| dataTypePlugin | STRING | yes |
| description | STRING | yes |
| enumId | STRING | yes |
| enumValues | UNKNOWN[] | yes |
| id | STRING | yes |
| isArray | BOOLEAN | yes |
| isNullable | BOOLEAN | yes |
| isPredefinedDataType | BOOLEAN | yes |
| isRequired | BOOLEAN | yes |
| name | STRING | yes |
| parentDataTypeId | STRING | yes |
| projectId | STRING | yes |
| ruleSetId | STRING | yes |
| updatedAt | DATE | yes |

### Declaration

Source: services/project-service/src/data-types/dto/create-data-type.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| kind | STRING | yes |
| pluginId | STRING | no |
| style | STRING | yes |

### DeclarationPreviewSpec

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| annotationMap | UNKNOWN | no |
| arrayTemplate | STRING | no |
| emptyBody | STRING | yes |
| fallbackType | STRING | yes |
| fieldLine | STRING | yes |
| footer | STRING | yes |
| header | STRING | yes |
| optionalAnnotation | STRING | no |
| optionalMarker | STRING | no |
| optionalTemplate | STRING | no |
| requiredAnnotation | STRING | no |
| typeMap | UNKNOWN | yes |

### DeclarationStyleContribution

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| badge | STRING | yes |
| description | STRING | yes |
| id | STRING | yes |
| imports | STRING[] | no |
| label | STRING | yes |
| preview | DeclarationPreviewSpec | no |

### DeleteProjectResponse

Source: services/project-service/src/dto/delete-project.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| message | STRING | no |
| success | BOOLEAN | yes |

### DeleteQuery

A delete that also removes what uses the element: cascade true and the planHash of its can-delete check as plan.

| Field | Type | Required |
| --- | --- | --- |
| cascade | BOOLEAN | no |
| plan | STRING | no |

### DerivationRow

Prisma row Derivation (dataTypeId inherits from baseDataTypeId), as GET /:projectId/graph returns it

| Field | Type | Required |
| --- | --- | --- |
| baseDataTypeId | STRING | yes |
| createdAt | STRING | yes |
| dataTypeId | STRING | yes |
| id | STRING | yes |
| projectId | STRING | yes |
| updatedAt | STRING | yes |

### DesignFix

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| column | STRING | yes |
| enumId | STRING | no |
| enumName | STRING | no |
| keyType | UNKNOWN | no |
| kind | STRING | yes |
| table | STRING | no |
| targetColumn | STRING | no |
| targetTableId | STRING | no |
| targetTableName | STRING | no |
| type | UNKNOWN | no |

### DesignHint

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| column | STRING | yes |
| fixes | DesignFix[] | yes |
| kind | STRING | yes |
| params | UNKNOWN | yes |
| tableId | STRING | yes |
| tableName | STRING | yes |

### DesignHintColumn

A column of a table that is checked before it is saved.

| Field | Type | Required |
| --- | --- | --- |
| enumId | STRING | no |
| id | STRING | yes |
| listType | STRING | no |
| name | STRING | yes |
| primaryKey | BOOLEAN | no |
| type | STRING | yes |

### DesignHintDraft

what DesignHintDraft takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| columns | DesignHintColumn[] | yes |
| foreignKeys | DesignHintForeignKey[] | yes |
| id | STRING | no |
| name | STRING | yes |

### DesignHintForeignKey

A foreign key of a table that is checked before it is saved.

| Field | Type | Required |
| --- | --- | --- |
| columnIds | STRING[] | yes |
| targetTableId | STRING | yes |

### DuplicatedProject

The copy of a project.

| Field | Type | Required |
| --- | --- | --- |
| architecture | STRING | yes |
| createdAt | DATE | yes |
| description | STRING | yes |
| id | STRING | yes |
| name | STRING | yes |
| slug | STRING | yes |
| tags | STRING[] | yes |
| updatedAt | DATE | yes |

### DuplicateProject

what DuplicateProject takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| flows | BOOLEAN | no |
| members | BOOLEAN | no |
| name | STRING | no |
| repository | BOOLEAN | no |
| slug | STRING | no |
| variables | STRING | no |

### EdgeView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| access | STRING | no |
| connectionId | STRING | yes |
| fromNode | STRING | yes |
| key | STRING | yes |
| toNode | STRING | yes |

### ElementRef

An element at one end of a connection: its kind and id; endpointKey names one operation of an external tool.

| Field | Type | Required |
| --- | --- | --- |
| endpointKey | STRING | no |
| id | STRING | yes |
| type | STRING | yes |

### ElementRefView

An element at one end of a connection, with the label it is shown by.

| Field | Type | Required |
| --- | --- | --- |
| detail | STRING | no |
| endpointKey | STRING | no |
| id | STRING | yes |
| label | STRING | yes |
| missing | BOOLEAN | no |
| serviceId | STRING | no |
| type | STRING | yes |

### EndpointBodyRef

Source: services/project-service/src/endpoints/dto/create-endpoint.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| dataTypeId | STRING | no |

### EndpointRecord

Return type, derived by the TypeScript compiler from services/project-service — one endpoint of the model

| Field | Type | Required |
| --- | --- | --- |
| bodyDatatypeId | STRING | no |
| createdAt | STRING | yes |
| description | STRING | no |
| formDatatypeId | STRING | no |
| headerDatatypeId | STRING | no |
| id | STRING | yes |
| method | STRING | yes |
| name | STRING | yes |
| path | STRING | yes |
| pathParamDatatypeId | STRING | no |
| projectId | STRING | yes |
| queryParamDatatypeId | STRING | no |
| serviceId | STRING | yes |
| updatedAt | STRING | yes |

### EndpointResponseAssociationRow

Prisma row EndpointResponseAssociation: response type per endpoint and status code

| Field | Type | Required |
| --- | --- | --- |
| createdAt | STRING | yes |
| dataTypeId | STRING | yes |
| endpointId | STRING | yes |
| httpStatusCode | INTEGER | yes |
| id | STRING | yes |
| isArray | BOOLEAN | yes |
| projectId | STRING | yes |
| updatedAt | STRING | yes |

### EndpointView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| bodyDatatypeId | STRING | yes |
| createdAt | DATE | yes |
| description | STRING | yes |
| formDatatypeId | STRING | yes |
| headerDatatypeId | STRING | yes |
| id | STRING | yes |
| method | STRING | yes |
| name | STRING | yes |
| path | STRING | yes |
| pathParamDatatypeId | STRING | yes |
| projectId | STRING | yes |
| queryParamDatatypeId | STRING | yes |
| responseDataTypes | EndpointViewResponseDataType[] | yes |
| serviceId | STRING | yes |
| updatedAt | DATE | yes |

### EndpointViewResponseDataType

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| createdAt | DATE | yes |
| dataTypeId | STRING | no |
| endpointId | STRING | yes |
| httpStatusCode | INTEGER | yes |
| id | STRING | yes |
| isArray | BOOLEAN | yes |
| isPredefinedDataType | BOOLEAN | yes |
| projectId | STRING | yes |
| updatedAt | DATE | yes |

### EnumMember

One value of an enum.

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | yes |
| value | UNKNOWN | yes |

### EnumView

An enum with its values.

| Field | Type | Required |
| --- | --- | --- |
| createdAt | DATE | yes |
| description | STRING | yes |
| id | STRING | yes |
| kind | STRING | yes |
| members | EnumMember[] | yes |
| name | STRING | yes |
| updatedAt | DATE | yes |

### EnvironmentVariableRow

Prisma row EnvironmentVariables (kind: plaintext \| masked), as GET /:projectId/graph returns it

| Field | Type | Required |
| --- | --- | --- |
| appliesToFutureServices | BOOLEAN | yes |
| createdAt | STRING | yes |
| id | STRING | yes |
| key | STRING | yes |
| kind | STRING | yes |
| projectId | STRING | yes |
| updatedAt | STRING | yes |
| value | STRING | no |

### EventRecord

Return type, derived by the TypeScript compiler from services/project-service — one event of the model

| Field | Type | Required |
| --- | --- | --- |
| createdAt | STRING | yes |
| description | STRING | no |
| id | STRING | yes |
| name | STRING | yes |
| payloadDataTypeId | STRING | yes |
| projectId | STRING | yes |
| updatedAt | STRING | yes |

### EventView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| createdAt | DATE | yes |
| description | STRING | yes |
| id | STRING | yes |
| name | STRING | yes |
| payloadDataTypeId | STRING | yes |
| projectId | STRING | yes |
| updatedAt | DATE | yes |

### ExtensionInstallArgs

The arguments of `genara extension install`.

| Field | Type | Required |
| --- | --- | --- |
| names | STRING[] | yes |

### ExtensionListArgs

The arguments of `genara extension list`.

| Field | Type | Required |
| --- | --- | --- |
| all | BOOLEAN | no |

### ExtensionUninstallArgs

The arguments of `genara extension uninstall`.

| Field | Type | Required |
| --- | --- | --- |
| names | STRING[] | yes |

### ExtensionUpgradeArgs

The arguments of `genara extension upgrade`.

| Field | Type | Required |
| --- | --- | --- |
| names | STRING[] | no |

### ExternalToolView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| access | ToolAccessView[] | yes |
| createdAt | DATE | yes |
| description | STRING | yes |
| id | STRING | yes |
| name | STRING | yes |
| updatedAt | DATE | yes |

### FieldConstraints

The rules of a field or a rule set.

| Field | Type | Required |
| --- | --- | --- |
| endsWith | STRING | no |
| exclusiveMaximum | DOUBLE | no |
| exclusiveMinimum | DOUBLE | no |
| format | STRING | no |
| includes | STRING | no |
| maximum | DOUBLE | no |
| maxItems | INTEGER | no |
| maxLength | INTEGER | no |
| minimum | DOUBLE | no |
| minItems | INTEGER | no |
| minLength | INTEGER | no |
| multipleOf | DOUBLE | no |
| pattern | STRING | no |
| startsWith | STRING | no |
| uniqueItems | BOOLEAN | no |

### FieldReference

The collection or table a field points at.

| Field | Type | Required |
| --- | --- | --- |
| kind | STRING | yes |
| targetId | STRING | yes |

### FieldRow

Prisma row Field from services/project-service/prisma/schema.prisma, as GET /:projectId/graph returns it

| Field | Type | Required |
| --- | --- | --- |
| createdAt | STRING | yes |
| dataTypeId | STRING | yes |
| dataTypePlugin | STRING | no |
| description | STRING | no |
| id | STRING | yes |
| isArray | BOOLEAN | yes |
| isPredefinedDataType | BOOLEAN | yes |
| isRequired | BOOLEAN | yes |
| name | STRING | yes |
| parentDataTypeId | STRING | yes |
| projectId | STRING | yes |
| updatedAt | STRING | yes |

### FindProject

what FindProject takes as its query

| Field | Type | Required |
| --- | --- | --- |
| excludeDescription | BOOLEAN | no |
| excludeNamespaces | STRING | no |
| limit | INTEGER | no |
| namespace | STRING | no |
| page | INTEGER | no |
| plugins | STRING | no |
| search | STRING | no |
| sort | STRING | no |
| tags | STRING | no |

### FindProjectRequest

Source: services/project-service/src/dto/find-project.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| limit | DOUBLE | no |
| page | DOUBLE | no |

### FindProjectResponse

Source: services/project-service/src/dto/find-project.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| data | FindProjectResponseData[] | yes |
| limit | DOUBLE | yes |
| page | DOUBLE | yes |
| total | DOUBLE | yes |

### FindProjectResponseData

Source: services/project-service/src/dto/find-project.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| architecture | STRING | yes |
| createdAt | STRING | yes |
| description | STRING | no |
| endpointCount | INTEGER | yes |
| id | STRING | yes |
| name | STRING | yes |
| pluginIds | STRING[] | yes |
| serviceCount | INTEGER | yes |
| slug | STRING | yes |
| tags | STRING[] | yes |
| updatedAt | STRING | yes |

### FlowCanvas

what saveFlowCanvas takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| edges | UNKNOWN | yes |
| nodes | UNKNOWN | yes |
| version | INTEGER | no |

### FlowCanvasView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| edges | UNKNOWN | yes |
| nodes | UNKNOWN | yes |
| version | UNKNOWN | yes |

### FlowConnection

what addFlowConnection takes as its request body: a connection by id, or its two ends

| Field | Type | Required |
| --- | --- | --- |
| connectionId | STRING | no |
| from | ElementRef | no |
| to | ElementRef | no |

### FlowConnectionsView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| added | INTEGER | yes |
| flow | FlowConnectionsViewFlow | yes |

### FlowConnectionsViewFlow

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| createdAt | DATE | yes |
| description | STRING | yes |
| edges | EdgeView[] | yes |
| id | STRING | yes |
| name | STRING | yes |
| nodes | NodeView[] | yes |
| updatedAt | DATE | yes |
| version | INTEGER | yes |

### FlowLayoutView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| createdAt | DATE | yes |
| description | STRING | yes |
| edges | EdgeView[] | yes |
| id | STRING | yes |
| name | STRING | yes |
| nodes | NodeView[] | yes |
| updatedAt | DATE | yes |
| version | INTEGER | yes |

### FlowPaletteView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| actors | FlowPaletteViewActor[] | yes |
| cronJobs | FlowPaletteViewCronJob[] | yes |
| databases | FlowPaletteViewDatabase[] | yes |
| endpoints | FlowPaletteViewEndpoint[] | yes |
| events | FlowPaletteViewEvent[] | yes |
| functions | FlowPaletteViewFunction[] | yes |
| services | FlowPaletteViewService[] | yes |
| tools | FlowPaletteViewTool[] | yes |

### FlowPaletteViewActor

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| detail | STRING | no |
| id | STRING | yes |
| label | STRING | yes |
| serviceId | STRING | no |

### FlowPaletteViewCronJob

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| detail | STRING | no |
| id | STRING | yes |
| label | STRING | yes |
| serviceId | STRING | no |

### FlowPaletteViewDatabase

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| detail | STRING | no |
| id | STRING | yes |
| label | STRING | yes |
| serviceId | STRING | no |

### FlowPaletteViewEndpoint

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| detail | STRING | no |
| id | STRING | yes |
| label | STRING | yes |
| serviceId | STRING | no |

### FlowPaletteViewEvent

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| detail | STRING | no |
| id | STRING | yes |
| label | STRING | yes |
| serviceId | STRING | no |

### FlowPaletteViewFunction

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| detail | STRING | no |
| id | STRING | yes |
| label | STRING | yes |
| serviceId | STRING | no |

### FlowPaletteViewService

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| id | STRING | yes |
| name | STRING | yes |

### FlowPaletteViewTool

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| detail | STRING | no |
| id | STRING | yes |
| label | STRING | yes |
| serviceId | STRING | no |

### FlowStateView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| state | STRING | yes |

### FlowView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| createdAt | DATE | yes |
| description | STRING | yes |
| edges | EdgeView[] | yes |
| id | STRING | yes |
| name | STRING | yes |
| nodes | NodeView[] | yes |
| updatedAt | DATE | yes |
| version | INTEGER | yes |

### FunctionQuery

the filters of listFunctions

| Field | Type | Required |
| --- | --- | --- |
| serviceId | STRING | no |

### FunctionView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| createdAt | DATE | yes |
| description | STRING | yes |
| id | STRING | yes |
| inputDataTypeId | STRING | yes |
| name | STRING | yes |
| outputDataTypeId | STRING | yes |
| projectId | STRING | yes |
| serviceId | STRING | yes |
| updatedAt | DATE | yes |

### GetProjectResponse

Source: services/project-service/src/dto/get-project.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| architecture | STRING | yes |
| createdAt | STRING | yes |
| description | STRING | no |
| id | STRING | yes |
| name | STRING | yes |
| slug | STRING | yes |
| tags | STRING[] | yes |
| updatedAt | STRING | yes |

### GrantAllConnections

what grantAllConnections takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| flowId | STRING | no |
| from | ElementRef | yes |
| serviceId | STRING | yes |

### HelpArgs

The arguments of `genara help`.

| Field | Type | Required |
| --- | --- | --- |
| topic | STRING[] | no |

### HistoryFeedQuery

which changes the feed shows

| Field | Type | Required |
| --- | --- | --- |
| actorId | STRING | no |
| entityId | STRING | no |
| entityType | STRING | no |
| limit | INTEGER | no |
| projectId | STRING | yes |

### HistoryListFeedResponse

Return type, derived by the TypeScript compiler from services/history-service — feed entry

| Field | Type | Required |
| --- | --- | --- |
| action | STRING | yes |
| actorId | STRING | no |
| correlationId | STRING | no |
| createdAt | STRING | yes |
| description | STRING | yes |
| diff | UNKNOWN | no |
| entityId | STRING | yes |
| entityName | STRING | yes |
| entityType | STRING | yes |
| id | STRING | yes |
| personalAccessToken | STRING | no |
| projectId | STRING | yes |
| revertedToVersion | DOUBLE | no |
| version | DOUBLE | yes |

### HistoryListVersionsResponse

Return type, derived by the TypeScript compiler from services/history-service — version of an entity

| Field | Type | Required |
| --- | --- | --- |
| action | STRING | yes |
| actorId | STRING | no |
| correlationId | STRING | no |
| createdAt | STRING | yes |
| delta | UNKNOWN | no |
| diff | UNKNOWN | no |
| entityId | STRING | yes |
| entityName | STRING | no |
| entityType | STRING | yes |
| eventId | STRING | no |
| id | STRING | yes |
| kind | STRING | no |
| personalAccessToken | STRING | no |
| projectId | STRING | yes |
| revertedToVersion | INTEGER | no |
| state | UNKNOWN | no |
| version | DOUBLE | yes |

### HistoryRestoreBody

the version to go back to

| Field | Type | Required |
| --- | --- | --- |
| version | INTEGER | yes |

### HistoryRestorePath

the element to restore

| Field | Type | Required |
| --- | --- | --- |
| entityId | STRING | yes |
| entityType | STRING | yes |
| projectId | STRING | yes |

### HistoryRestoreResponse

Return type, derived by the TypeScript compiler from services/history-service

| Field | Type | Required |
| --- | --- | --- |
| entityId | STRING | yes |
| entityType | STRING | yes |
| newVersion | DOUBLE | yes |
| restoredFromVersion | DOUBLE | yes |
| state | UNKNOWN | no |

### HistoryVersionQuery

the element and the version to show

| Field | Type | Required |
| --- | --- | --- |
| entityId | STRING | yes |
| entityType | STRING | yes |
| projectId | STRING | yes |
| version | INTEGER | yes |

### HistoryVersionsQuery

the element whose versions are listed

| Field | Type | Required |
| --- | --- | --- |
| entityId | STRING | yes |
| entityType | STRING | yes |
| projectId | STRING | yes |

### ImportProject

what ImportProject takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| architecture | STRING | no |
| databases | UNKNOWN[] | no |
| dataTypes | UNKNOWN[] | no |
| description | STRING | no |
| endpoints | UNKNOWN[] | no |
| leftovers | UNKNOWN[] | no |
| name | STRING | yes |
| plugins | STRING[] | no |
| pluginScopes | UNKNOWN | no |
| services | UNKNOWN[] | no |
| slug | STRING | yes |
| tables | UNKNOWN[] | no |
| variables | UNKNOWN[] | no |

### ImportVariables

what ImportVariables takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| variables | VariableImportEntry[] | yes |

### InitArgs

The arguments of `genara init`.

| Field | Type | Required |
| --- | --- | --- |
| folder | STRING | no |
| fromSpec | STRING | no |
| name | STRING | no |

### InstallArgs

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| config | UNKNOWN | no |
| cronJobs | STRING[] | no |
| databaseIds | STRING[] | no |
| plugin | STRING[] | yes |
| projectId | STRING | yes |
| serviceConfig | UNKNOWN | no |
| serviceIds | STRING[] | no |
| tools | STRING[] | no |

### LinkArgs

The arguments of `genara link`.

| Field | Type | Required |
| --- | --- | --- |
| list | BOOLEAN | no |
| project | STRING | no |
| service | STRING | no |

### LoginArgs

The arguments of `genara login`.

| Field | Type | Required |
| --- | --- | --- |
| apiBase | STRING | no |
| logout | BOOLEAN | no |
| password | BOOLEAN | no |
| pat | STRING | no |

### LsArgs

The arguments of genara ls

| Field | Type | Required |
| --- | --- | --- |
| projectId | STRING | yes |

### ModelApplyArgs

| Field | Type | Required |
| --- | --- | --- |
| file | STRING | no |
| plan | BOOLEAN | no |
| projectId | STRING | yes |

### ModelDeclarationContribution

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| annotationImport | STRING | no |
| arrayAnnotation | STRING | no |
| arrayTemplate | STRING | no |
| emptyBody | STRING | yes |
| fieldLine | STRING | yes |
| footer | STRING | yes |
| header | STRING | yes |
| imports | STRING[] | no |
| optionalAnnotation | STRING | no |
| optionalMarker | STRING | no |
| optionalTemplate | STRING | no |
| strategy | STRING | yes |

### ModelDisconnectArgs

The arguments of genara model disconnect

| Field | Type | Required |
| --- | --- | --- |
| end | STRING[] | yes |
| projectId | STRING | yes |

### ModelEndsArgs

| Field | Type | Required |
| --- | --- | --- |
| end | STRING[] | yes |
| flow | STRING | no |
| projectId | STRING | yes |

### ModelLineArgs

| Field | Type | Required |
| --- | --- | --- |
| line | STRING[] | yes |
| plan | BOOLEAN | no |
| projectId | STRING | yes |

### ModelShowArgs

| Field | Type | Required |
| --- | --- | --- |
| kind | STRING | no |
| name | STRING[] | no |
| projectId | STRING | yes |

### NodeView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| key | STRING | yes |
| position | NodeViewPosition | yes |
| ref | ElementRefView | yes |

### NodeViewPosition

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| x | INTEGER | yes |
| y | INTEGER | yes |

### PluginConfig

Return type, derived by the TypeScript compiler from services/project-service

| Field | Type | Required |
| --- | --- | --- |
| options | UNKNOWN | yes |
| rules | UNKNOWN | yes |

### PluginContributes

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| dataTypes | DataTypeContribution[] | no |
| declarationStyles | DeclarationStyleContribution[] | no |
| modelDeclaration | ModelDeclarationContribution | no |
| typeMappings | UNKNOWN | no |

### PluginContributionEntry

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| dependencies | UNKNOWN | yes |
| devDependencies | UNKNOWN | yes |
| files | ContributedFile[] | yes |
| pluginId | STRING | yes |
| removePaths | STRING[] | yes |
| scripts | UNKNOWN | yes |
| serviceIds | STRING[] | yes |

### PluginDevArgs

What genara plugin dev takes: the plugins in development, the specification, the output folder.

| Field | Type | Required |
| --- | --- | --- |
| dirs | STRING[] | no |
| once | BOOLEAN | no |
| out | STRING | no |
| port | STRING | no |
| spec | STRING | no |

### PluginInstallation

An installed plugin after a change, with the plugins that were installed with it.

| Field | Type | Required |
| --- | --- | --- |
| alsoEnabled | STRING[] | no |
| config | UpdatePluginConfig | yes |
| cronJobIds | STRING[] | yes |
| databaseIds | STRING[] | yes |
| enabled | BOOLEAN | yes |
| pluginId | STRING | yes |
| pluginPath | STRING | no |
| refinements | PluginRefinement[] | no |
| serviceConfig | UNKNOWN | no |
| serviceIds | STRING[] | yes |
| toolIds | STRING[] | yes |
| updatedAt | STRING | no |
| version | STRING | yes |

### PluginInstallationRow

Prisma row PluginInstallation; config is a Json column, empty serviceIds means all services

| Field | Type | Required |
| --- | --- | --- |
| config | UNKNOWN | yes |
| createdAt | STRING | yes |
| enabled | BOOLEAN | yes |
| id | STRING | yes |
| pluginId | STRING | yes |
| projectId | STRING | yes |
| serviceIds | STRING[] | yes |
| updatedAt | STRING | yes |
| version | STRING | yes |

### PluginInstallationsQuery

what PluginInstallationsQuery takes as its query

| Field | Type | Required |
| --- | --- | --- |
| excludeDescription | BOOLEAN | no |
| projectId | STRING | yes |

### PluginListArgs

The arguments of `genara plugin list`.

| Field | Type | Required |
| --- | --- | --- |
| all | BOOLEAN | no |
| search | STRING | no |

### PluginMaintainer

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| canMaintain | BOOLEAN | yes |

### PluginManifest

Source: libraries/plugin-contract/src/index.ts

| Field | Type | Required |
| --- | --- | --- |
| category | STRING | no |
| configPathOptionKey | STRING | no |
| contributes | UNKNOWN | no |
| dependencies | UNKNOWN | no |
| description | STRING | yes |
| docsUrl | STRING | no |
| id | STRING | yes |
| name | STRING | no |
| options | UNKNOWN[] | no |
| ownedPaths | STRING[] | no |
| rules | UNKNOWN[] | no |
| vendor | STRING | yes |

### PluginOption

Return type, derived by the TypeScript compiler from services/plugin-service — union of the option kinds, merged

| Field | Type | Required |
| --- | --- | --- |
| changeWarning | STRING | no |
| default | UNKNOWN | no |
| description | STRING | no |
| key | STRING | yes |
| kind | STRING | yes |
| label | STRING | yes |
| max | DOUBLE | no |
| maxEntries | DOUBLE | no |
| min | DOUBLE | no |
| placeholder | STRING | no |
| values | PluginOptionValues[] | no |

### PluginOptionValues

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| label | STRING | yes |
| value | STRING | yes |

### PluginParams

Source: services/project-service/src/plugins/dto/plugin-params.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| name | STRING | yes |
| namespace | STRING | yes |
| projectId | STRING | yes |

### PluginRefinement

A field the plugin gives a narrower type.

| Field | Type | Required |
| --- | --- | --- |
| fieldId | STRING | yes |
| type | STRING | yes |

### PluginRule

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| default | STRING | yes |
| description | STRING | yes |
| docsUrl | STRING | no |
| id | STRING | yes |
| label | STRING | yes |

### PluginShowArgs

The arguments of `genara plugin show`.

| Field | Type | Required |
| --- | --- | --- |
| plugin | STRING | yes |

### PredefinedDataType

A type every project has from the start.

| Field | Type | Required |
| --- | --- | --- |
| createdAt | DATE | yes |
| description | STRING | yes |
| label | STRING | yes |
| name | STRING | yes |
| programmingLanguage | STRING | yes |
| sortOrder | INTEGER | yes |
| updatedAt | DATE | yes |

### PredefinedDataTypeResponse

Source: services/project-service/src/predefined-data-types/dto/predefined-data-type.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| createdAt | STRING | yes |
| description | STRING | no |
| label | STRING | yes |
| name | STRING | yes |
| programmingLanguage | STRING | yes |
| sortOrder | DOUBLE | yes |
| updatedAt | STRING | yes |

### ProcessRecord

Return type, derived by the TypeScript compiler from services/project-service — one process of the model

| Field | Type | Required |
| --- | --- | --- |
| createdAt | STRING | yes |
| description | STRING | yes |
| id | STRING | yes |
| name | STRING | yes |
| projectId | STRING | yes |
| serviceId | STRING | yes |
| updatedAt | STRING | yes |

### ProjectDefaults

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| folderRoot | STRING | yes |

### ProjectGraphResponse

Project with all rows from projectGraphInclude (services/project-service/src/project.service.ts) — the input of the specification builder

| Field | Type | Required |
| --- | --- | --- |
| accessEntries | ProjectUpsertEntryResponse[] | yes |
| architecture | STRING | yes |
| createdAt | STRING | yes |
| dataTypes | DataTypeRecord[] | yes |
| deletedAt | STRING | no |
| derivations | DerivationRow[] | yes |
| description | STRING | no |
| endpointResponseAssociations | EndpointResponseAssociationRow[] | yes |
| endpoints | EndpointRecord[] | yes |
| events | EventRecord[] | yes |
| fields | FieldRow[] | yes |
| id | STRING | yes |
| name | STRING | yes |
| pluginInstallations | PluginInstallationRow[] | yes |
| processes | ProcessRecord[] | yes |
| services | ServiceRecord[] | yes |
| slug | STRING | yes |
| tags | STRING[] | yes |
| updatedAt | STRING | yes |
| variables | EnvironmentVariableRow[] | yes |
| variableServiceAssociations | VariableServiceAssociationRow[] | yes |
| workflows | WorkflowRow[] | yes |

### ProjectRef

Source: services/project-service/src/plugins/dto/project-ref.dto.ts (same in plugin-service)

| Field | Type | Required |
| --- | --- | --- |
| projectId | STRING | yes |

### ProjectSlugRef

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| projectId | STRING | yes |
| slug | STRING | yes |

### ProjectUpsertEntryResponse

Return type, derived by the TypeScript compiler from services/project-service — entry of the access matrix

| Field | Type | Required |
| --- | --- | --- |
| actorRef | STRING | yes |
| actorType | STRING | yes |
| allowed | BOOLEAN | yes |
| createdAt | STRING | yes |
| description | STRING | yes |
| endpointId | STRING | yes |
| id | STRING | yes |
| projectId | STRING | yes |
| serviceId | STRING | no |
| updatedAt | STRING | yes |

### PublishArgs

The arguments of `genara plugin publish`.

| Field | Type | Required |
| --- | --- | --- |
| dir | STRING | no |
| pat | STRING | no |
| scan | BOOLEAN | no |

### PublishArtifact

Source: services/plugin-service/src/dto/publish-artifact.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| bundle | UNKNOWN | no |
| compatibility | UNKNOWN | no |
| manifest | UNKNOWN | yes |
| version | STRING | yes |

### PublishedVersion

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| artifactHash | STRING | no |
| artifactId | STRING | yes |
| outputFingerprint | STRING | yes |
| publishedAt | STRING | yes |
| version | STRING | yes |

### PullArgs

The input of `pull`.

| Field | Type | Required |
| --- | --- | --- |
| dryRun | BOOLEAN | no |

### PurgedProject

A project that is gone for good.

| Field | Type | Required |
| --- | --- | --- |
| message | STRING | no |
| purged | BOOLEAN | no |
| success | BOOLEAN | yes |

### PurgeProjectParams

Source: services/history-service/src/dto/purge-project.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| projectId | STRING | yes |

### PurgeProjectResult

Source: libraries/history-contract/src/index.ts

| Field | Type | Required |
| --- | --- | --- |
| deletedFeedEntries | DOUBLE | yes |
| deletedVersions | DOUBLE | yes |

### RecordHistory

Source: services/history-service/src/dto/record-history.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| action | STRING | yes |
| actorId | STRING | no |
| correlationId | STRING | no |
| entityId | STRING | yes |
| entityName | STRING | no |
| entityType | STRING | yes |
| projectId | STRING | yes |
| revertedToVersion | DOUBLE | no |
| state | UNKNOWN | no |

### RecordHistoryResult

Source: libraries/history-contract/src/index.ts

| Field | Type | Required |
| --- | --- | --- |
| entityName | STRING | yes |
| feedEntryId | STRING | no |
| skipped | BOOLEAN | no |
| version | DOUBLE | yes |

### ReferenceGroup

Return type, derived by the TypeScript compiler from services/project-service

| Field | Type | Required |
| --- | --- | --- |
| items | ReferenceItem[] | yes |
| label | STRING | yes |
| type | STRING | yes |

### ReferenceItem

Return type, derived by the TypeScript compiler from services/project-service

| Field | Type | Required |
| --- | --- | --- |
| id | STRING | yes |
| label | STRING | yes |

### RegistryStatus

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| url | STRING | yes |

### RemovedPlugin

A plugin that was removed, with those that needed it.

| Field | Type | Required |
| --- | --- | --- |
| alsoDisabled | STRING[] | yes |
| pluginId | STRING | yes |
| version | STRING | yes |

### RemovePluginQuery

what RemovePluginQuery takes as its query

| Field | Type | Required |
| --- | --- | --- |
| keep | STRING[] | no |

### ReplaceCollection

what ReplaceCollection takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| dataTypeId | STRING | no |
| description | STRING | no |
| fields | CollectionField[] | yes |
| indexes | CollectionIndex[] | yes |
| name | STRING | yes |
| timestamps | BOOLEAN | yes |

### ReplaceTable

what ReplaceTable takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| columns | TableColumn[] | no |
| description | STRING | no |
| foreignKeys | TableForeignKey[] | no |
| indexes | TableIndex[] | no |
| name | STRING | no |

### ResolveArgs

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| file | STRING | yes |
| mine | BOOLEAN | no |
| take | STRING | no |
| theirs | BOOLEAN | no |

### ResponseDataType

Source: services/project-service/src/endpoints/dto/create-endpoint.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| dataTypeId | STRING | yes |
| httpStatusCode | DOUBLE | yes |
| isArray | BOOLEAN | no |

### RevokeAllConnections

what revokeAllConnections takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| from | ElementRef | yes |
| serviceId | STRING | yes |

### RuleSetFieldsView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| constraints | FieldConstraints | yes |
| createdAt | DATE | yes |
| description | STRING | yes |
| fieldType | STRING | yes |
| id | STRING | yes |
| name | STRING | yes |
| projectId | STRING | yes |
| suggestFor | STRING[] | yes |
| updatedAt | DATE | yes |
| usedBy | RuleSetUsageView[] | yes |

### RuleSetUsageView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| dataTypeId | STRING | yes |
| dataTypeName | STRING | yes |
| fieldId | STRING | yes |
| fieldName | STRING | yes |

### RuleSetView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| constraints | FieldConstraints | yes |
| createdAt | DATE | yes |
| description | STRING | yes |
| fieldType | STRING | yes |
| id | STRING | yes |
| name | STRING | yes |
| projectId | STRING | yes |
| suggestFor | STRING[] | yes |
| updatedAt | DATE | yes |
| usedBy | RuleSetUsageView[] | yes |

### RunLogLine

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| code | STRING | no |
| files | INTEGER | no |
| kind | STRING | yes |
| path | STRING | no |
| paths | STRING[] | no |
| phase | STRING | no |
| source | STRING | yes |
| version | STRING | no |

### RunRecord

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| errorCode | STRING | no |
| errors | STRING[] | yes |
| fileCount | INTEGER | no |
| finishedAt | STRING | no |
| folder | STRING | no |
| id | STRING | yes |
| log | RunLogLine[] | yes |
| logs | UNKNOWN | yes |
| phase | STRING | no |
| pluginVersions | UNKNOWN | yes |
| projectId | STRING | yes |
| startedAt | STRING | yes |
| status | STRING | yes |
| steps | RunRecordStep[] | yes |

### RunRecordStep

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| ms | INTEGER | yes |
| phase | STRING | yes |
| status | STRING | yes |

### SavedFlowCanvas

A saved drawing: its new version and how many connections it made.

| Field | Type | Required |
| --- | --- | --- |
| createdConnections | INTEGER | yes |
| success | BOOLEAN | yes |
| version | INTEGER | no |

### ScanRepository

what ScanRepository takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| branch | STRING | no |
| include | STRING[] | no |
| skip | STRING[] | no |
| source | STRING | yes |

### SearchQuery

Source: services/project-service/src/search/dto/search-query.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| excludeDescription | BOOLEAN | no |
| q | STRING | no |
| scope | STRING | no |

### SearchResult

A hit of the search.

| Field | Type | Required |
| --- | --- | --- |
| id | STRING | yes |
| serviceId | STRING | no |
| subtitle | STRING | no |
| title | STRING | yes |
| type | STRING | yes |

### ServiceDependency

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| connections | INTEGER | yes |
| flows | ServiceDependencyFlow[] | yes |
| fromServiceId | STRING | yes |
| toServiceId | STRING | yes |

### ServiceDependencyFlow

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| id | STRING | yes |
| name | STRING | yes |

### ServiceDuplicateView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| baseUrl | STRING | yes |
| createdAt | DATE | yes |
| description | STRING | yes |
| id | STRING | yes |
| name | STRING | yes |
| projectId | STRING | yes |
| updatedAt | DATE | yes |

### ServiceRecord

Return type, derived by the TypeScript compiler from services/project-service — one service of the model

| Field | Type | Required |
| --- | --- | --- |
| baseUrl | STRING | no |
| createdAt | STRING | yes |
| description | STRING | no |
| id | STRING | yes |
| name | STRING | yes |
| projectId | STRING | yes |
| updatedAt | STRING | yes |

### ServiceView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| baseUrl | STRING | yes |
| createdAt | DATE | yes |
| description | STRING | yes |
| id | STRING | yes |
| name | STRING | yes |
| projectId | STRING | yes |
| updatedAt | DATE | yes |

### SetConnection

One connection to make or to change.

| Field | Type | Required |
| --- | --- | --- |
| access | STRING | no |
| from | ElementRef | yes |
| to | ElementRef | yes |

### SetManyConnections

what setManyConnections takes as its request body: the changes of one save

| Field | Type | Required |
| --- | --- | --- |
| remove | STRING[] | no |
| set | SetConnection[] | no |

### SlugAvailability

Whether a short name is still free.

| Field | Type | Required |
| --- | --- | --- |
| available | BOOLEAN | yes |

### SlugAvailabilityQuery

what SlugAvailabilityQuery takes as its query

| Field | Type | Required |
| --- | --- | --- |
| excludeDescription | BOOLEAN | no |
| slug | STRING | yes |

### StoredInstallation

Return type, derived by the TypeScript compiler from services/project-service

| Field | Type | Required |
| --- | --- | --- |
| config | UpdatePluginConfig | yes |
| cronJobIds | STRING[] | yes |
| databaseIds | STRING[] | yes |
| enabled | BOOLEAN | yes |
| pluginId | STRING | yes |
| pluginPath | STRING | no |
| refinements | PluginRefinement[] | no |
| serviceConfig | UNKNOWN | no |
| serviceIds | STRING[] | yes |
| toolIds | STRING[] | yes |
| updatedAt | STRING | yes |
| version | STRING | yes |

### StudioArgs

The arguments of `genara studio`.

| Field | Type | Required |
| --- | --- | --- |
| host | STRING | no |
| port | STRING | no |

### StudioChangesArgs

The input of `studio changes`.

| Field | Type | Required |
| --- | --- | --- |
| project | STRING | no |

### StudioRenderProjectArgs

The arguments of `genara studio render-project`.

| Field | Type | Required |
| --- | --- | --- |
| plan | BOOLEAN | no |
| plugins | STRING | no |
| project | STRING | no |
| services | STRING[] | no |

### SuccessResult

Answer of a change that has nothing more to say.

| Field | Type | Required |
| --- | --- | --- |
| success | BOOLEAN | yes |

### TableColumn

A column of a table.

| Field | Type | Required |
| --- | --- | --- |
| default | STRING | no |
| description | STRING | no |
| enumId | STRING | no |
| enumValues | UNKNOWN[] | no |
| id | STRING | yes |
| listType | STRING | no |
| name | STRING | yes |
| nullable | BOOLEAN | no |
| primaryKey | BOOLEAN | no |
| type | STRING | yes |

### TableForeignKey

Columns of a table that name a row of another one.

| Field | Type | Required |
| --- | --- | --- |
| columnIds | STRING[] | yes |
| onDelete | STRING | no |
| targetColumnIds | STRING[] | yes |
| targetTableId | STRING | yes |

### TableIndex

An index of a table.

| Field | Type | Required |
| --- | --- | --- |
| columns | TableIndexColumn[] | yes |
| name | STRING | no |
| unique | BOOLEAN | yes |

### TableIndexColumn

A column of an index.

| Field | Type | Required |
| --- | --- | --- |
| columnId | STRING | yes |
| direction | STRING | no |

### TableView

A table with its columns, foreign keys and indexes.

| Field | Type | Required |
| --- | --- | --- |
| columns | TableColumn[] | yes |
| createdAt | DATE | yes |
| databaseId | STRING | yes |
| description | STRING | yes |
| foreignKeys | TableForeignKey[] | yes |
| id | STRING | yes |
| indexes | TableIndex[] | yes |
| name | STRING | yes |
| updatedAt | DATE | yes |

### ToolAccessView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| actorId | STRING | no |
| actorRef | STRING | yes |
| actorType | STRING | yes |
| endpointKey | STRING | yes |
| flows | ToolAccessViewFlow[] | yes |

### ToolAccessViewFlow

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| id | STRING | yes |
| name | STRING | yes |

### UninstallArgs

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| plugin | STRING[] | yes |
| projectId | STRING | yes |

### UpdateActor

what updateActor takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | no |
| role | STRING | no |

### UpdateCronJob

what UpdateCronJob takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | no |
| schedule | STRING | no |
| timezone | STRING | no |

### UpdateDatabase

what UpdateDatabase takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | no |
| validation | STRING | no |

### UpdateDataType

Source: services/project-service/src/data-types/dto/update-data-type.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| baseTypeIds | STRING[] | no |
| declaration | UpdateDataTypeDeclaration | no |
| declarationStyle | STRING | no |
| description | STRING | no |
| fields | UpdateDataTypeFields[] | no |
| name | STRING | no |

### UpdateDataTypeDeclaration

Source: services/project-service/src/data-types/dto/update-data-type.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| kind | STRING | yes |
| pluginId | STRING | no |
| style | STRING | yes |

### UpdateDataTypeFields

Source: services/project-service/src/data-types/dto/update-data-type.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| isArray | BOOLEAN | yes |
| isPredefined | BOOLEAN | no |
| isRequired | BOOLEAN | yes |
| name | STRING | yes |
| type | STRING | yes |
| typePlugin | STRING | no |

### UpdateEndpoint

Source: services/project-service/src/endpoints/dto/update-endpoint.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| bodyDatatypeId | STRING | no |
| description | STRING | no |
| formDatatypeId | STRING | no |
| headerDatatypeId | STRING | no |
| method | STRING | no |
| name | STRING | no |
| path | STRING | no |
| pathParamDatatypeId | STRING | no |
| queryParamDatatypeId | STRING | no |
| responseBody | UpdateEndpointResponseBody | no |
| responseDataTypes | UpdateEndpointResponseDataTypes[] | no |

### UpdateEndpointResponseBody

Source: services/project-service/src/endpoints/dto/update-endpoint.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| dataTypeId | STRING | no |

### UpdateEndpointResponseDataTypes

Source: services/project-service/src/endpoints/dto/update-endpoint.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| dataTypeId | STRING | yes |
| httpStatusCode | DOUBLE | yes |
| isArray | BOOLEAN | no |

### UpdateEnum

what UpdateEnum takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| kind | STRING | no |
| members | EnumMember[] | no |
| name | STRING | no |

### UpdateEvent

Source: services/project-service/src/events/dto/update-event.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | no |
| payloadDataTypeId | STRING | no |

### UpdateExternalTool

what UpdateExternalTool takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | no |

### UpdateFlow

what updateFlow takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | no |

### UpdateFunction

what updateFunction takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| inputDataTypeId | STRING | no |
| name | STRING | no |
| outputDataTypeId | STRING | no |
| serviceId | STRING | no |

### UpdateImportLeftover

what UpdateImportLeftover takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| status | STRING | yes |

### UpdatePlugin

Source: services/project-service/src/plugins/dto/update-plugin.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| alsoDisable | STRING[] | no |
| config | UpdatePluginConfig | no |
| cronJobIds | STRING[] | no |
| databaseIds | STRING[] | no |
| enabled | BOOLEAN | no |
| keep | STRING[] | no |
| serviceConfig | UNKNOWN | no |
| serviceIds | STRING[] | no |
| toolIds | STRING[] | no |
| version | STRING | no |

### UpdatePluginConfig

Source: services/project-service/src/plugins/dto/update-plugin.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| options | UNKNOWN | no |
| rules | UNKNOWN | no |

### UpdateProjectRequest

Source: services/project-service/src/dto/update-project.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | no |
| tags | STRING[] | no |

### UpdateProjectResponse

Source: services/project-service/src/dto/update-project.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| architecture | STRING | yes |
| createdAt | STRING | yes |
| description | STRING | no |
| id | STRING | yes |
| name | STRING | yes |
| slug | STRING | yes |
| tags | STRING[] | yes |
| updatedAt | STRING | yes |

### UpdateRuleSet

what UpdateRuleSet takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| constraints | FieldConstraints | no |
| description | STRING | no |
| fieldType | STRING | no |
| name | STRING | no |
| suggestFor | STRING[] | no |

### UpdateService

Source: services/project-service/src/dto/update-service.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| baseUrl | STRING | no |
| description | STRING | no |
| name | STRING | no |

### UpdateVariable

Source: services/project-service/src/variables/dto/update-variable.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| appliesToFutureServices | BOOLEAN | no |
| fileName | STRING | no |
| key | STRING | no |
| kind | STRING | no |
| masked | BOOLEAN | no |
| overrides | UNKNOWN | no |
| serviceIds | STRING[] | no |
| value | STRING | no |

### UpdateWorkload

what updateWorkload takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | no |
| serviceIds | STRING[] | no |

### VariableImportEntry

One variable of an import.

| Field | Type | Required |
| --- | --- | --- |
| appliesToFutureServices | BOOLEAN | no |
| fileName | STRING | no |
| key | STRING | yes |
| kind | STRING | no |
| masked | BOOLEAN | no |
| overrides | UNKNOWN | no |
| serviceIds | STRING[] | no |
| value | STRING | no |

### VariableImportView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| created | INTEGER | yes |
| updated | INTEGER | yes |
| variables | VariableImportViewVariable[] | yes |

### VariableImportViewVariable

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| appliesToFutureServices | BOOLEAN | yes |
| createdAt | DATE | yes |
| fileName | STRING | no |
| id | STRING | yes |
| key | STRING | yes |
| kind | STRING | yes |
| masked | BOOLEAN | yes |
| overrides | UNKNOWN | yes |
| serviceIds | STRING[] | yes |
| updatedAt | DATE | yes |
| value | STRING | yes |

### VariableRecord

Return type, derived by the TypeScript compiler from services/project-service — one variable of the model

| Field | Type | Required |
| --- | --- | --- |
| appliesToFutureServices | BOOLEAN | yes |
| createdAt | STRING | yes |
| id | STRING | yes |
| key | STRING | yes |
| kind | STRING | yes |
| overrides | UNKNOWN | yes |
| serviceIds | STRING[] | yes |
| updatedAt | STRING | yes |
| value | STRING | no |

### VariableServiceAssociationRow

Prisma row VariableServiceAssociation; overrideValue null inherits the project default

| Field | Type | Required |
| --- | --- | --- |
| createdAt | STRING | yes |
| id | STRING | yes |
| overrideValue | STRING | no |
| projectId | STRING | yes |
| serviceId | STRING | yes |
| updatedAt | STRING | yes |
| variableId | STRING | yes |

### VariableView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| appliesToFutureServices | BOOLEAN | yes |
| createdAt | DATE | yes |
| fileName | STRING | no |
| id | STRING | yes |
| key | STRING | yes |
| kind | STRING | yes |
| masked | BOOLEAN | yes |
| overrides | UNKNOWN | yes |
| serviceIds | STRING[] | yes |
| updatedAt | DATE | yes |
| value | STRING | yes |

### WorkflowRow

Prisma row Workflow without crdtState (left out via omit); elements and connectors are Json columns

| Field | Type | Required |
| --- | --- | --- |
| connectors | UNKNOWN | yes |
| createdAt | STRING | yes |
| description | STRING | yes |
| elements | UNKNOWN | yes |
| id | STRING | yes |
| name | STRING | yes |
| projectId | STRING | yes |
| updatedAt | STRING | yes |

### WorkloadView

Read from the answer of the API in packages/core

| Field | Type | Required |
| --- | --- | --- |
| createdAt | DATE | yes |
| description | STRING | yes |
| id | STRING | yes |
| name | STRING | yes |
| serviceIds | STRING[] | yes |
| updatedAt | DATE | yes |

## Who calls whom

```mermaid
flowchart LR
  historyService[history-service] --> projectService[project-service]
  localWorkspace[local-workspace] --> pluginService[plugin-service]
  localWorkspace[local-workspace] --> projectService[project-service]
  localWorkspace[local-workspace] --> uiService[ui-service]
  modelEditor[model-editor] --> historyService[history-service]
  modelEditor[model-editor] --> localWorkspace[local-workspace]
  modelEditor[model-editor] --> pluginService[plugin-service]
  modelEditor[model-editor] --> projectLocal[project-local]
  modelEditor[model-editor] --> projectService[project-service]
  pluginAuthoring[plugin-authoring] --> localService[local-service]
  pluginAuthoring[plugin-authoring] --> pluginService[plugin-service]
  projectLocal[project-local] --> pluginService[plugin-service]
  projectService[project-service] --> historyLocal[history-local]
  projectService[project-service] --> pluginService[plugin-service]
  renderSync[render-sync] --> localWorkspace[local-workspace]
  renderSync[render-sync] --> pluginService[plugin-service]
  renderSync[render-sync] --> projectService[project-service]
  uiService[ui-service] --> historyService[history-service]
  uiService[ui-service] --> pluginService[plugin-service]
  uiService[ui-service] --> projectLocal[project-local]
  uiService[ui-service] --> projectService[project-service]
```

## Roles

A caller whose token carries one of these roles may call the endpoint. "any valid token" lets every signed-in caller in, "anyone (public)" needs no token; "nobody (closed)" marks an endpoint closed until a connection lets a caller in.

| Service | Method | Path | Roles |
| --- | --- | --- | --- |
| extension-manager | POST | `/completion` | anyone (public) |
| extension-manager | POST | `/doctor` | anyone (public) |
| extension-manager | POST | `/extension/install` | anyone (public) |
| extension-manager | POST | `/extension/list` | anyone (public) |
| extension-manager | POST | `/extension/uninstall` | anyone (public) |
| extension-manager | POST | `/extension/upgrade` | anyone (public) |
| extension-manager | POST | `/help` | anyone (public) |
| extension-manager | POST | `/status` | anyone (public) |
| extension-manager | POST | `/version` | anyone (public) |
| history-service | GET | `/feed` | anyone (public) |
| history-service | GET | `/version` | anyone (public) |
| history-service | GET | `/versions` | anyone (public) |
| history-service | POST | `/:projectId/history/:entityType/:entityId/restore` | anyone (public) |
| local-service | POST | `/plugins` | anyone (public) |
| local-workspace | POST | `/guide` | anyone (public) |
| local-workspace | POST | `/init` | anyone (public) |
| local-workspace | POST | `/studio` | anyone (public) |
| model-editor | POST | `/install` | anyone (public) |
| model-editor | POST | `/ls` | anyone (public) |
| model-editor | POST | `/model/add` | anyone (public) |
| model-editor | POST | `/model/apply` | anyone (public) |
| model-editor | POST | `/model/connect` | anyone (public) |
| model-editor | POST | `/model/delete` | anyone (public) |
| model-editor | POST | `/model/disconnect` | anyone (public) |
| model-editor | POST | `/model/show` | anyone (public) |
| model-editor | POST | `/uninstall` | anyone (public) |
| plugin-authoring | POST | `/plugin/dev` | anyone (public) |
| plugin-authoring | POST | `/plugin/list` | anyone (public) |
| plugin-authoring | POST | `/plugin/publish` | anyone (public) |
| plugin-authoring | POST | `/plugin/show` | anyone (public) |
| plugin-service | GET | `/registry/status` | nobody (closed) |
| project-service | DELETE | `/:projectId/actors/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/collections/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/cron-jobs/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/data-types/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/databases/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/enums/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/events/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/external-tools/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/flows/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/functions/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/purge` | anyone (public) |
| project-service | DELETE | `/:projectId/rule-sets/:id/fields/:fieldId` | anyone (public) |
| project-service | DELETE | `/:projectId/rule-sets/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/services/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/services/:serviceId/endpoints/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/tables/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/variables/:id` | anyone (public) |
| project-service | DELETE | `/:projectId/workloads/:id` | anyone (public) |
| project-service | DELETE | `/:projectId` | anyone (public) |
| project-service | GET | `/:projectId/actors/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/actors/:id` | anyone (public) |
| project-service | GET | `/:projectId/actors` | anyone (public) |
| project-service | GET | `/:projectId/collections/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/collections/:id` | anyone (public) |
| project-service | GET | `/:projectId/collections` | anyone (public) |
| project-service | GET | `/:projectId/connections/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/connections/:id` | anyone (public) |
| project-service | GET | `/:projectId/connections/service-dependencies` | anyone (public) |
| project-service | GET | `/:projectId/connections` | anyone (public) |
| project-service | GET | `/:projectId/cron-jobs/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/cron-jobs/:id` | anyone (public) |
| project-service | GET | `/:projectId/cron-jobs` | anyone (public) |
| project-service | GET | `/:projectId/data-types/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/data-types/:id` | anyone (public) |
| project-service | GET | `/:projectId/data-types/references` | anyone (public) |
| project-service | GET | `/:projectId/data-types` | anyone (public) |
| project-service | GET | `/:projectId/databases/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/databases/:id` | anyone (public) |
| project-service | GET | `/:projectId/databases` | anyone (public) |
| project-service | GET | `/:projectId/enums/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/enums/:id` | anyone (public) |
| project-service | GET | `/:projectId/enums` | anyone (public) |
| project-service | GET | `/:projectId/events/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/events/:id` | anyone (public) |
| project-service | GET | `/:projectId/events` | anyone (public) |
| project-service | GET | `/:projectId/external-tools/:id` | anyone (public) |
| project-service | GET | `/:projectId/external-tools` | anyone (public) |
| project-service | GET | `/:projectId/flows/:id/canvas` | anyone (public) |
| project-service | GET | `/:projectId/flows/:id` | anyone (public) |
| project-service | GET | `/:projectId/flows/palette` | anyone (public) |
| project-service | GET | `/:projectId/flows` | anyone (public) |
| project-service | GET | `/:projectId/functions/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/functions/:id` | anyone (public) |
| project-service | GET | `/:projectId/functions` | anyone (public) |
| project-service | GET | `/:projectId/graph` | anyone (public) |
| project-service | GET | `/:projectId/plugins` | anyone (public) |
| project-service | GET | `/:projectId/rule-sets/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/rule-sets` | anyone (public) |
| project-service | GET | `/:projectId/search` | anyone (public) |
| project-service | GET | `/:projectId/services/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/services/:id` | anyone (public) |
| project-service | GET | `/:projectId/services/:serviceId/endpoints/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/services/:serviceId/endpoints/:id/lineage` | anyone (public) |
| project-service | GET | `/:projectId/services/:serviceId/endpoints/:id` | anyone (public) |
| project-service | GET | `/:projectId/services/:serviceId/endpoints` | anyone (public) |
| project-service | GET | `/:projectId/services` | anyone (public) |
| project-service | GET | `/:projectId/tables/:id/can-delete` | anyone (public) |
| project-service | GET | `/:projectId/tables/:id` | anyone (public) |
| project-service | GET | `/:projectId/tables/design-hints` | anyone (public) |
| project-service | GET | `/:projectId/tables` | anyone (public) |
| project-service | GET | `/:projectId/variables/:id` | anyone (public) |
| project-service | GET | `/:projectId/variables` | anyone (public) |
| project-service | GET | `/:projectId/workloads/:id` | anyone (public) |
| project-service | GET | `/:projectId/workloads` | anyone (public) |
| project-service | GET | `/:projectId` | anyone (public) |
| project-service | GET | `/` | anyone (public) |
| project-service | GET | `/predefined-data-types` | anyone (public) |
| project-service | GET | `/trash` | anyone (public) |
| project-service | PATCH | `/:projectId/actors/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/cron-jobs/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/data-types/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/databases/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/enums/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/events/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/external-tools/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/flows/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/functions/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/plugins/:namespace/:name` | anyone (public) |
| project-service | PATCH | `/:projectId/rule-sets/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/services/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/services/:serviceId/endpoints/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/variables/:id` | anyone (public) |
| project-service | PATCH | `/:projectId/workloads/:id` | anyone (public) |
| project-service | PATCH | `/:projectId` | anyone (public) |
| project-service | POST | `/:projectId/actors` | anyone (public) |
| project-service | POST | `/:projectId/collections` | anyone (public) |
| project-service | POST | `/:projectId/cron-jobs` | anyone (public) |
| project-service | POST | `/:projectId/data-types` | anyone (public) |
| project-service | POST | `/:projectId/databases` | anyone (public) |
| project-service | POST | `/:projectId/duplicate` | anyone (public) |
| project-service | POST | `/:projectId/enums` | anyone (public) |
| project-service | POST | `/:projectId/events` | anyone (public) |
| project-service | POST | `/:projectId/external-tools` | anyone (public) |
| project-service | POST | `/:projectId/flows/:id/layout` | anyone (public) |
| project-service | POST | `/:projectId/flows` | anyone (public) |
| project-service | POST | `/:projectId/functions` | anyone (public) |
| project-service | POST | `/:projectId/restore` | anyone (public) |
| project-service | POST | `/:projectId/rule-sets/:id/fields` | anyone (public) |
| project-service | POST | `/:projectId/rule-sets` | anyone (public) |
| project-service | POST | `/:projectId/services/:id/duplicate` | anyone (public) |
| project-service | POST | `/:projectId/services/:serviceId/endpoints` | anyone (public) |
| project-service | POST | `/:projectId/services` | anyone (public) |
| project-service | POST | `/:projectId/tables` | anyone (public) |
| project-service | POST | `/:projectId/variables/import` | anyone (public) |
| project-service | POST | `/:projectId/variables` | anyone (public) |
| project-service | POST | `/:projectId/workloads` | anyone (public) |
| project-service | POST | `/` | anyone (public) |
| project-service | PUT | `/:projectId/collections/:id` | anyone (public) |
| project-service | PUT | `/:projectId/flows/:id/canvas` | anyone (public) |
| project-service | PUT | `/:projectId/tables/:id` | anyone (public) |
| render-sync | POST | `/conflicts` | anyone (public) |
| render-sync | POST | `/link` | anyone (public) |
| render-sync | POST | `/login` | anyone (public) |
| render-sync | POST | `/pull` | anyone (public) |
| render-sync | POST | `/resolve` | anyone (public) |
| render-sync | POST | `/watch` | anyone (public) |
| ui-service | GET | `/` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/connections/:workloadId` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/connections/access` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/connections/actors` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/connections` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/data-type/:dataTypeId` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/data-types` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/databases/:databaseId` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/databases` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/deployment` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/endpoints` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/enums` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/events` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/export` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/flows/:flowId` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/flows/drafts/:draftId` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/flows` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/functions` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/history/:changeId` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/history/compare` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/history` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/infrastructure` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/plugins/:pluginId` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/plugins` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/services/:serviceId` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/services` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/settings` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/tools/:toolId` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/tools` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/variables/:variableKey` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/variables/import` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/variables` | anyone (public) |
| ui-service | GET | `/project/:projectSlug/workloads` | anyone (public) |
| ui-service | GET | `/project/:projectSlug` | anyone (public) |
| ui-service | GET | `/projects` | anyone (public) |
