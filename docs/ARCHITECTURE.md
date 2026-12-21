# Genara OSS — architecture

Genara OSS: the local Genara. ui-service is the web app, Genara Studio (genara studio). The command line is the core genara with extensions, one service each: extension-manager, render-sync, local-workspace, plugin-authoring, and the REST clients model-editor-local and model-editor-cloud of project-service. project-service holds the model, history-service the history, plugin-service proxies the registry. Everything lives in one SQLite file (genara-db).

_Generated from the specification; edits here are overwritten on the next export._

## Services

### extension-manager

The core program genara (@genara-io/cli) and the extensions installed with it: help, and genara extension list\|install\|uninstall\|upgrade. Every other word runs the extension that answers it, an executable genara-<word> on the PATH, the way kubectl runs its plugins.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| POST | `/extension/install` | ExtensionInstallArgs | — |
| POST | `/extension/list` | ExtensionListArgs | — |
| POST | `/extension/uninstall` | ExtensionUninstallArgs | — |
| POST | `/extension/upgrade` | ExtensionUpgradeArgs | — |
| POST | `/help` | HelpArgs | — |

### history-service

Change history/versions (:3004, historydb). Public under /api/history-service. Called by project-service (record), auth-service (pseudonymize). Calls: project-service (apply-restore), permission-service (audience, may), notification-service.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| DELETE | `/:projectId` | — | 200 PurgeProjectResult |
| GET | `/:projectId/changes/stream` | — | — |
| POST | `/:projectId/history/:entityType/:entityId/restore` | HistoryRestoreBody | 200 HistoryRestoreResponse |
| GET | `/feed` | — | 200 HistoryListFeedResponse[] |
| POST | `/record` | RecordHistory | 201 RecordHistoryResult |
| GET | `/version` | — | 200 HistoryListVersionsResponse |
| GET | `/versions` | — | 200 HistoryListVersionsResponse[] |

### local-workspace

The extension @genara-io/local-workspace: projects on this computer, in the local database, and the web app on localhost. genara studio opens the web app, genara init creates a project; the hidden studio api and studio render-project let the other extensions use the database.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| POST | `/init` | InitArgs | — |
| POST | `/studio` | StudioArgs | — |
| POST | `/studio/api` | — | — |
| POST | `/studio/render-project` | StudioRenderProjectArgs | — |

### plugin-authoring

The extension @genara-io/plugin-authoring: building and shipping plugins. genara render renders a project or a spec file with plugins offline; genara plugin dev\|pack\|trust previews, packs and trusts a plugin; genara publish uploads the plugins of a catalog folder to the registry.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| POST | `/plugin/dev` | PluginDevArgs | — |
| POST | `/plugin/list` | PluginListArgs | — |
| POST | `/plugin/pack` | PluginPackArgs | — |
| POST | `/plugin/trust` | PluginTrustArgs | — |
| POST | `/publish` | PublishArgs | — |
| POST | `/render` | RenderArgs | — |

### plugin-service

Proxy in front of the public plugin registry that genara.io operates. The genara-cli and the UI query catalog, artifacts and versions here and publish here. The service forwards to the registry.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| GET | `/artifact-lookup` | — | — |
| GET | `/artifacts/:namespaceId/:name` | — | — |
| GET | `/artifacts/:namespaceId/:name/:version` | — | 200 ArtifactPackage |
| PATCH | `/artifacts/:namespaceId/:name/:version` | — | — |
| GET | `/artifacts/:namespaceId/:name/maintainer` | — | — |
| GET | `/catalog` | — | 200 PluginManifest[] |
| GET | `/contributions` | — | 200 ContributionsResult |
| GET | `/local` | — | — |
| POST | `/local` | — | — |
| DELETE | `/local/:id` | — | — |
| POST | `/publish` | PublishArtifact | 201 PublishedVersion |

### project-service

The specification of a project and its meta information: name, address, folder in the file system, search, plugin installations, import, and every element (services, endpoints, data types, enums, events, processes, tables, collections, variables, workflows, external tools, databases, cron jobs, access rules); writes to genara-db.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| GET | `/` | — | 200 FindProjectResponse |
| POST | `/` | CreateProjectRequest | 201 CreateProjectResponse |
| DELETE | `/:projectId` | — | 200 DeleteProjectResponse |
| GET | `/:projectId` | — | 200 GetProjectResponse |
| PATCH | `/:projectId` | UpdateProjectRequest | 200 UpdateProjectResponse |
| GET | `/:projectId/access-control/entries` | — | — |
| PUT | `/:projectId/access-control/entries` | UpsertAccessEntry | — |
| DELETE | `/:projectId/access-control/entries/:id` | — | — |
| PUT | `/:projectId/access-control/entries/bulk` | SetManyAccessControl | — |
| GET | `/:projectId/access-control/matrix` | — | — |
| GET | `/:projectId/collections` | — | — |
| POST | `/:projectId/collections` | CreateCollection | — |
| DELETE | `/:projectId/collections/:id` | — | — |
| GET | `/:projectId/collections/:id` | — | — |
| PUT | `/:projectId/collections/:id` | ReplaceCollection | — |
| GET | `/:projectId/collections/:id/can-delete` | — | — |
| GET | `/:projectId/cron-jobs` | — | — |
| POST | `/:projectId/cron-jobs` | CreateCronJob | — |
| DELETE | `/:projectId/cron-jobs/:id` | — | — |
| GET | `/:projectId/cron-jobs/:id` | — | — |
| PATCH | `/:projectId/cron-jobs/:id` | UpdateCronJob | — |
| GET | `/:projectId/cron-jobs/:id/can-delete` | — | — |
| DELETE | `/:projectId/cron-jobs/:id/draft` | — | — |
| GET | `/:projectId/data-types` | — | — |
| POST | `/:projectId/data-types` | CreateDataType | — |
| DELETE | `/:projectId/data-types/:id` | — | — |
| GET | `/:projectId/data-types/:id` | — | — |
| PATCH | `/:projectId/data-types/:id` | UpdateDataType | — |
| GET | `/:projectId/data-types/:id/can-delete` | — | — |
| DELETE | `/:projectId/data-types/:id/draft` | — | — |
| GET | `/:projectId/data-types/references` | — | — |
| GET | `/:projectId/databases` | — | — |
| POST | `/:projectId/databases` | CreateDatabase | — |
| DELETE | `/:projectId/databases/:id` | — | — |
| GET | `/:projectId/databases/:id` | — | — |
| PATCH | `/:projectId/databases/:id` | UpdateDatabase | — |
| GET | `/:projectId/databases/:id/can-delete` | — | — |
| DELETE | `/:projectId/databases/:id/draft` | — | — |
| POST | `/:projectId/databases/:id/links` | LinkDatabase | — |
| DELETE | `/:projectId/databases/:id/links/:serviceId` | — | — |
| POST | `/:projectId/duplicate` | DuplicateProject | — |
| GET | `/:projectId/enums` | — | — |
| POST | `/:projectId/enums` | CreateEnum | — |
| DELETE | `/:projectId/enums/:id` | — | — |
| GET | `/:projectId/enums/:id` | — | — |
| PATCH | `/:projectId/enums/:id` | UpdateEnum | — |
| GET | `/:projectId/enums/:id/can-delete` | — | — |
| DELETE | `/:projectId/enums/:id/draft` | — | — |
| GET | `/:projectId/events` | — | — |
| POST | `/:projectId/events` | CreateEvent | — |
| DELETE | `/:projectId/events/:id` | — | — |
| GET | `/:projectId/events/:id` | — | — |
| PATCH | `/:projectId/events/:id` | UpdateEvent | — |
| GET | `/:projectId/events/:id/can-delete` | — | — |
| DELETE | `/:projectId/events/:id/draft` | — | — |
| GET | `/:projectId/external-tools` | — | — |
| POST | `/:projectId/external-tools` | CreateExternalTool | — |
| DELETE | `/:projectId/external-tools/:id` | — | — |
| GET | `/:projectId/external-tools/:id` | — | — |
| PATCH | `/:projectId/external-tools/:id` | UpdateExternalTool | — |
| DELETE | `/:projectId/external-tools/:id/draft` | — | — |
| POST | `/:projectId/external-tools/:id/links` | LinkExternalTool | — |
| DELETE | `/:projectId/external-tools/:id/links/:serviceId` | — | — |
| GET | `/:projectId/graph` | — | 200 ProjectGraphResponse |
| GET | `/:projectId/import-leftovers` | — | — |
| PATCH | `/:projectId/import-leftovers/:id` | UpdateImportLeftover | — |
| POST | `/:projectId/import-leftovers/recheck` | — | — |
| GET | `/:projectId/plugins` | — | — |
| DELETE | `/:projectId/plugins/:namespace/:name` | — | — |
| PATCH | `/:projectId/plugins/:namespace/:name` | UpdatePlugin | — |
| GET | `/:projectId/processes` | — | — |
| DELETE | `/:projectId/purge` | — | — |
| POST | `/:projectId/restore` | — | — |
| GET | `/:projectId/rule-sets` | — | — |
| POST | `/:projectId/rule-sets` | CreateRuleSet | — |
| DELETE | `/:projectId/rule-sets/:id` | — | — |
| PATCH | `/:projectId/rule-sets/:id` | UpdateRuleSet | — |
| GET | `/:projectId/rule-sets/:id/can-delete` | — | — |
| POST | `/:projectId/rule-sets/:id/fields` | AttachRuleSetFields | — |
| DELETE | `/:projectId/rule-sets/:id/fields/:fieldId` | — | — |
| GET | `/:projectId/search` | — | — |
| GET | `/:projectId/services` | — | — |
| POST | `/:projectId/services` | CreateService | — |
| DELETE | `/:projectId/services/:id` | — | — |
| GET | `/:projectId/services/:id` | — | — |
| PATCH | `/:projectId/services/:id` | UpdateService | — |
| GET | `/:projectId/services/:id/can-delete` | — | — |
| DELETE | `/:projectId/services/:id/draft` | — | — |
| POST | `/:projectId/services/:id/duplicate` | — | — |
| GET | `/:projectId/services/:serviceId/endpoints` | — | — |
| POST | `/:projectId/services/:serviceId/endpoints` | CreateEndpoint | — |
| DELETE | `/:projectId/services/:serviceId/endpoints/:id` | — | — |
| GET | `/:projectId/services/:serviceId/endpoints/:id` | — | — |
| PATCH | `/:projectId/services/:serviceId/endpoints/:id` | UpdateEndpoint | — |
| GET | `/:projectId/services/:serviceId/endpoints/:id/can-delete` | — | — |
| DELETE | `/:projectId/services/:serviceId/endpoints/:id/draft` | — | — |
| GET | `/:projectId/services/:serviceId/endpoints/:id/lineage` | — | — |
| GET | `/:projectId/services/:serviceId/processes` | — | — |
| POST | `/:projectId/services/:serviceId/processes` | CreateProcess | — |
| DELETE | `/:projectId/services/:serviceId/processes/:id` | — | — |
| GET | `/:projectId/services/:serviceId/processes/:id` | — | — |
| PATCH | `/:projectId/services/:serviceId/processes/:id` | UpdateProcess | — |
| GET | `/:projectId/services/:serviceId/processes/:id/can-delete` | — | — |
| DELETE | `/:projectId/services/:serviceId/processes/:id/draft` | — | — |
| GET | `/:projectId/slug-availability` | — | — |
| DELETE | `/:projectId/star` | — | — |
| PUT | `/:projectId/star` | — | — |
| GET | `/:projectId/tables` | — | — |
| POST | `/:projectId/tables` | CreateTable | — |
| DELETE | `/:projectId/tables/:id` | — | — |
| GET | `/:projectId/tables/:id` | — | — |
| PUT | `/:projectId/tables/:id` | ReplaceTable | — |
| GET | `/:projectId/tables/:id/can-delete` | — | — |
| DELETE | `/:projectId/tables/:id/draft` | — | — |
| GET | `/:projectId/tables/design-hints` | — | — |
| POST | `/:projectId/tables/design-hints` | DesignHintDraft | — |
| GET | `/:projectId/variables` | — | — |
| POST | `/:projectId/variables` | CreateVariable | — |
| DELETE | `/:projectId/variables/:id` | — | — |
| GET | `/:projectId/variables/:id` | — | — |
| PATCH | `/:projectId/variables/:id` | UpdateVariable | — |
| DELETE | `/:projectId/variables/:id/draft` | — | — |
| POST | `/:projectId/variables/import` | ImportVariables | — |
| GET | `/:projectId/workflows` | — | — |
| POST | `/:projectId/workflows` | CreateWorkflow | — |
| DELETE | `/:projectId/workflows/:id` | — | — |
| GET | `/:projectId/workflows/:id` | — | — |
| PATCH | `/:projectId/workflows/:id` | UpdateWorkflow | — |
| GET | `/:projectId/workflows/:id/canvas` | — | — |
| PUT | `/:projectId/workflows/:id/canvas` | WorkflowCanvas | — |
| DELETE | `/:projectId/workflows/:id/draft` | — | — |
| DELETE | `/:projectId/workflows/:id/meta-draft` | — | — |
| GET | `/:projectId/workflows/palette` | — | — |
| GET | `/:projectId/workflows/service-dependencies` | — | — |
| GET | `/by-address/:handle/:slug` | — | — |
| POST | `/import` | ImportProject | — |
| POST | `/import/probe` | ScanRepository | — |
| POST | `/import/scan` | ScanRepository | — |
| GET | `/plugins/installations` | — | — |
| GET | `/predefined-data-types` | — | — |
| GET | `/starred` | — | — |
| GET | `/trash` | — | — |

### render-sync

The extension @genara-io/render-sync: the renders of a platform project in a folder. Sign in, link the folder to a project, pull its renders once or continuously.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| POST | `/link` | LinkArgs | — |
| POST | `/login` | LoginArgs | — |
| POST | `/run` | — | — |
| POST | `/watch` | — | — |

### ui-service

Starts the website on localhost with genara studio and serves the frontend. The frontend calls the specification services directly, without an intermediate layer.

| Method | Path | Body | Responds with |
| --- | --- | --- | --- |
| GET | `/` | — | — |
| GET | `/assets/:file` | — | — |
| GET | `/project/:projectSlug` | — | — |
| GET | `/project/:projectSlug/access` | — | — |
| GET | `/project/:projectSlug/data-type/:dataTypeId` | — | — |
| GET | `/project/:projectSlug/data-types` | — | — |
| GET | `/project/:projectSlug/databases` | — | — |
| GET | `/project/:projectSlug/databases/:databaseId` | — | — |
| GET | `/project/:projectSlug/deployment` | — | — |
| GET | `/project/:projectSlug/endpoints` | — | — |
| GET | `/project/:projectSlug/enums` | — | — |
| GET | `/project/:projectSlug/events` | — | — |
| GET | `/project/:projectSlug/export` | — | — |
| GET | `/project/:projectSlug/history` | — | — |
| GET | `/project/:projectSlug/history/:changeId` | — | — |
| GET | `/project/:projectSlug/history/compare` | — | — |
| GET | `/project/:projectSlug/infrastructure` | — | — |
| GET | `/project/:projectSlug/plugins` | — | — |
| GET | `/project/:projectSlug/plugins/:pluginId` | — | — |
| GET | `/project/:projectSlug/processes` | — | — |
| GET | `/project/:projectSlug/services` | — | — |
| GET | `/project/:projectSlug/services/:serviceId` | — | — |
| GET | `/project/:projectSlug/settings` | — | — |
| GET | `/project/:projectSlug/tools` | — | — |
| GET | `/project/:projectSlug/tools/:toolId` | — | — |
| GET | `/project/:projectSlug/variables` | — | — |
| GET | `/project/:projectSlug/variables/:variableKey` | — | — |
| GET | `/project/:projectSlug/variables/import` | — | — |
| GET | `/project/:projectSlug/workflows` | — | — |
| GET | `/project/:projectSlug/workflows/:workflowId` | — | — |
| GET | `/projects` | — | — |

## Data types

### AccessControlFilter

what AccessControlFilter takes as its query

| Field | Type | Required |
| --- | --- | --- |
| actorRef | STRING | no |
| actorType | STRING | no |
| allowed | BOOLEAN | no |
| endpointId | STRING | no |
| excludeDescription | BOOLEAN | no |
| limit | INTEGER | no |
| method | STRING | no |
| offset | INTEGER | no |
| path | STRING | no |
| serviceId | STRING | no |

### AccessMatrix

Return type, derived by the TypeScript compiler from services/project-service — access matrix of the generated app

| Field | Type | Required |
| --- | --- | --- |
| actors | AccessMatrixActor[] | yes |
| endpoints | AccessMatrixEndpoints[] | yes |
| entries | AccessMatrixEntries[] | yes |

### AccessMatrixActor

Return type, derived by the TypeScript compiler from services/project-service

| Field | Type | Required |
| --- | --- | --- |
| label | STRING | yes |
| ref | STRING | yes |
| type | STRING | yes |

### AccessMatrixEndpoints

Return type, derived by the TypeScript compiler from services/project-service

| Field | Type | Required |
| --- | --- | --- |
| id | STRING | yes |
| method | STRING | yes |
| name | STRING | yes |
| path | STRING | yes |
| serviceId | STRING | yes |

### AccessMatrixEntries

Return type, derived by the TypeScript compiler from services/project-service

| Field | Type | Required |
| --- | --- | --- |
| actorRef | STRING | yes |
| actorType | STRING | yes |
| allowed | BOOLEAN | yes |
| description | STRING | yes |
| endpointId | STRING | yes |
| id | STRING | yes |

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
| artifactId | STRING | yes |
| version | STRING | yes |

### AttachRuleSetFields

what AttachRuleSetFields takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| fieldIds | STRING[] | yes |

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

### CreateCollection

what CreateCollection takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| databaseId | STRING | yes |
| dataTypeId | STRING | no |
| description | STRING | no |
| fields | UNKNOWN[] | yes |
| indexes | UNKNOWN[] | yes |
| name | STRING | yes |
| timestamps | BOOLEAN | yes |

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
| members | UNKNOWN[] | yes |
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

### CreateProcess

Source: services/project-service/src/processes/dto/create-process.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | yes |
| name | STRING | yes |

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
| updatedAt | STRING | yes |
| userId | STRING | yes |

### CreateRuleSet

what CreateRuleSet takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| constraints | UNKNOWN | yes |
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
| columns | UNKNOWN[] | yes |
| databaseId | STRING | yes |
| description | STRING | no |
| foreignKeys | UNKNOWN[] | yes |
| indexes | UNKNOWN[] | no |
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

### CreateWorkflow

Source: services/project-service/src/workflows/dto/create-workflow.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | yes |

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

### DesignHintDraft

what DesignHintDraft takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| columns | UNKNOWN[] | yes |
| foreignKeys | UNKNOWN[] | yes |
| id | STRING | no |
| name | STRING | yes |

### DuplicateProject

what DuplicateProject takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| members | BOOLEAN | no |
| name | STRING | no |
| repository | BOOLEAN | no |
| slug | STRING | no |
| variables | STRING | no |
| workflows | BOOLEAN | no |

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
| id | STRING | yes |
| name | STRING | yes |
| slug | STRING | yes |
| updatedAt | STRING | yes |
| userId | STRING | yes |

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
| updatedAt | STRING | yes |
| userId | STRING | yes |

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
| createdAt | STRING | yes |
| entityId | STRING | yes |
| entityType | STRING | yes |
| id | STRING | yes |
| personalAccessToken | STRING | no |
| projectId | STRING | yes |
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
| variables | UNKNOWN[] | yes |

### InitArgs

The arguments of `genara init`.

| Field | Type | Required |
| --- | --- | --- |
| folder | STRING | no |
| fromSpec | STRING | no |
| name | STRING | no |

### LinkArgs

The arguments of `genara link`.

| Field | Type | Required |
| --- | --- | --- |
| list | BOOLEAN | no |
| project | STRING | no |
| service | STRING | no |

### LinkDatabase

what LinkDatabase takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| access | STRING | no |
| serviceId | STRING | yes |

### LinkExternalTool

what LinkExternalTool takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| endpointKey | STRING | no |
| serviceId | STRING | yes |

### LoginArgs

The arguments of `genara login`.

| Field | Type | Required |
| --- | --- | --- |
| apiBase | STRING | no |
| logout | BOOLEAN | no |
| password | BOOLEAN | no |
| pat | STRING | no |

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

The arguments of `genara plugin dev`.

| Field | Type | Required |
| --- | --- | --- |
| dir | STRING | no |
| port | STRING | no |
| with | STRING[] | no |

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
| search | STRING | no |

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

### PluginPackArgs

The arguments of `genara plugin pack`.

| Field | Type | Required |
| --- | --- | --- |
| dir | STRING | no |
| out | STRING | no |

### PluginParams

Source: services/project-service/src/plugins/dto/plugin-params.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| name | STRING | yes |
| namespace | STRING | yes |
| projectId | STRING | yes |

### PluginRule

Return type, derived by the TypeScript compiler from services/plugin-service

| Field | Type | Required |
| --- | --- | --- |
| default | STRING | yes |
| description | STRING | yes |
| docsUrl | STRING | no |
| id | STRING | yes |
| label | STRING | yes |

### PluginTrustArgs

The arguments of `genara plugin trust`.

| Field | Type | Required |
| --- | --- | --- |
| archive | STRING | yes |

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
| updatedAt | STRING | yes |
| userId | STRING | yes |
| variables | EnvironmentVariableRow[] | yes |
| variableServiceAssociations | VariableServiceAssociationRow[] | yes |
| workflows | WorkflowRow[] | yes |

### ProjectRef

Source: services/project-service/src/plugins/dto/project-ref.dto.ts (same in plugin-service)

| Field | Type | Required |
| --- | --- | --- |
| projectId | STRING | yes |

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

The arguments of `genara publish`.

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

### RenderArgs

The arguments of `genara render`.

| Field | Type | Required |
| --- | --- | --- |
| archive | STRING[] | no |
| into | STRING | no |
| out | STRING | no |
| plan | BOOLEAN | no |
| plugins | STRING | no |
| project | STRING | no |
| services | STRING[] | no |
| spec | STRING | no |

### ReplaceCollection

what ReplaceCollection takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| dataTypeId | STRING | no |
| description | STRING | no |
| fields | UNKNOWN[] | yes |
| indexes | UNKNOWN[] | yes |
| name | STRING | yes |
| timestamps | BOOLEAN | yes |

### ReplaceTable

what ReplaceTable takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| columns | UNKNOWN[] | no |
| description | STRING | no |
| foreignKeys | UNKNOWN[] | no |
| indexes | UNKNOWN[] | no |
| name | STRING | no |

### ResponseDataType

Source: services/project-service/src/endpoints/dto/create-endpoint.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| dataTypeId | STRING | yes |
| httpStatusCode | DOUBLE | yes |
| isArray | BOOLEAN | no |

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

### ServiceDependency

Return type, derived by the TypeScript compiler from services/project-service — derived from workflow arrows

| Field | Type | Required |
| --- | --- | --- |
| fromServiceId | STRING | yes |
| toServiceId | STRING | yes |
| workflows | ServiceDependencyWorkflows[] | yes |

### ServiceDependencyWorkflows

Return type, derived by the TypeScript compiler from services/project-service

| Field | Type | Required |
| --- | --- | --- |
| id | STRING | yes |
| name | STRING | yes |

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

### SetManyAccessControl

what SetManyAccessControl takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| actorRef | STRING | yes |
| actorType | STRING | yes |
| allowed | BOOLEAN | yes |
| endpointIds | STRING[] | yes |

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
| enabled | BOOLEAN | yes |
| pluginId | STRING | yes |
| serviceIds | STRING[] | yes |
| updatedAt | STRING | yes |
| version | STRING | yes |

### StudioArgs

The arguments of `genara studio`.

| Field | Type | Required |
| --- | --- | --- |
| host | STRING | no |
| port | STRING | no |

### StudioRenderProjectArgs

The arguments of `genara studio render-project`.

| Field | Type | Required |
| --- | --- | --- |
| archive | STRING[] | no |
| plan | BOOLEAN | no |
| plugins | STRING | no |
| project | STRING | no |
| services | STRING[] | no |

### UnlinkExternalToolQuery

what UnlinkExternalToolQuery takes as its query

| Field | Type | Required |
| --- | --- | --- |
| endpointKey | STRING | no |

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
| members | UNKNOWN[] | no |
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

### UpdateProcess

Source: services/project-service/src/processes/dto/update-process.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | no |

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
| createdAt | STRING | yes |
| description | STRING | no |
| id | STRING | yes |
| name | STRING | yes |
| slug | STRING | yes |
| updatedAt | STRING | yes |
| userId | STRING | yes |

### UpdateRuleSet

what UpdateRuleSet takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| constraints | UNKNOWN | no |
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

### UpdateWorkflow

Source: services/project-service/src/workflows/dto/update-workflow.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| description | STRING | no |
| name | STRING | no |

### UpsertAccessEntry

Source: services/project-service/src/access-control/dto/upsert-access-entry.dto.ts

| Field | Type | Required |
| --- | --- | --- |
| actorRef | STRING | yes |
| actorType | STRING | yes |
| allowed | BOOLEAN | yes |
| description | STRING | no |
| endpointId | STRING | yes |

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

### WorkflowCanvas

what WorkflowCanvas takes as its request body

| Field | Type | Required |
| --- | --- | --- |
| connectors | UNKNOWN | yes |
| elements | UNKNOWN | yes |
| version | INTEGER | no |

### WorkflowElementView

Return type, derived by the TypeScript compiler from services/project-service

| Field | Type | Required |
| --- | --- | --- |
| detail | STRING | no |
| eventType | STRING | no |
| id | STRING | yes |
| label | STRING | yes |
| missing | BOOLEAN | no |
| position | WorkflowElementViewPosition | yes |
| refId | STRING | no |
| type | STRING | yes |

### WorkflowElementViewPosition

Return type, derived by the TypeScript compiler from services/project-service

| Field | Type | Required |
| --- | --- | --- |
| x | DOUBLE | yes |
| y | DOUBLE | yes |

### WorkflowPalette

Return type, derived by the TypeScript compiler from services/project-service

| Field | Type | Required |
| --- | --- | --- |
| endpoints | WorkflowPaletteEntry[] | yes |
| events | WorkflowPaletteEntry[] | yes |
| processes | WorkflowPaletteEntry[] | yes |

### WorkflowPaletteEntry

Return type, derived by the TypeScript compiler from services/project-service (PaletteEntry)

| Field | Type | Required |
| --- | --- | --- |
| detail | STRING | no |
| id | STRING | yes |
| label | STRING | yes |
| serviceId | STRING | no |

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

### WorkflowState

Source: services/project-service/src/workflows/dto/workflow-state.dto.ts — Yjs update, base64

| Field | Type | Required |
| --- | --- | --- |
| state | STRING | yes |

### WorkflowViewConnectors

Return type, derived by the TypeScript compiler from services/project-service

| Field | Type | Required |
| --- | --- | --- |
| destinationId | STRING | yes |
| id | STRING | yes |
| originId | STRING | yes |

## Who calls whom

```mermaid
flowchart LR
  historyService[history-service] --> projectService[project-service]
  localWorkspace[local-workspace] --> projectService[project-service]
  localWorkspace[local-workspace] --> uiService[ui-service]
  pluginAuthoring[plugin-authoring] --> pluginService[plugin-service]
  projectService[project-service] --> historyService[history-service]
  projectService[project-service] --> pluginService[plugin-service]
  renderSync[render-sync] --> historyService[history-service]
  renderSync[render-sync] --> pluginService[plugin-service]
  renderSync[render-sync] --> projectService[project-service]
  uiService[ui-service] --> historyService[history-service]
  uiService[ui-service] --> projectService[project-service]
```
