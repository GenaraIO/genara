import type { McpServer } from "@modelcontextprotocol/server";
import { DATABASE_KINDS, FIELD_CONSTRAINT_FORMATS, isCronSchedule } from "@genara-io/sdk-spec";
import * as z from "zod/v4";
import type { Backend } from "./backend";
import { GenaraApiError } from "./errors";
import { databaseGroupsSchema, isRecord, PLUGIN_ARGUMENTS, serviceGroupsSchema, wrapPluginOptions } from "./plugin-groups";
import { resolveTableRefs } from "./table-refs";
import { acceptJsonText } from "./json-text";
import { buildRenameNote, renameToSql } from "./sql-names";
import { filterCatalog } from "./catalog-view";
import { buildListAnswer, buildNameIndex, createEach, pickNamedId, type NameIndex, type Outcome } from "./batch";
import { buildGroupNote } from "./group-note";
import { buildReachNote } from "./reach-note";
import { collectPluginWarnings } from "./plugin-warnings";
import { buildConciseValue, encodeAsToonIfShorter, offersResponseFormat, responseFormatField, shapeAnswer, type ResponseFormat } from "./response-format";
import {
  canDeleteDataType,
  canDeleteEndpoint,
  canDeleteCronJob,
  canDeleteProcess,
  canDeleteService,
  createCronJob,
  createProcess,
  deleteCronJob,
  deleteProcess,
  listEvents,
  createEvent,
  updateEvent,
  canDeleteEvent,
  deleteEvent,
  listCronJobs,
  listProcesses,
  listProjectProcesses,
  updateCronJob,
  updateProject,
  updateProcess,
  createDataType,
  createEndpoint,
  createEnvironmentVariable,
  createProject,
  createService,
  createWorkflow,
  deleteDataType,
  deleteEndpoint,
  deleteEnvironmentVariable,
  deleteProject,
  deleteService,
  deleteWorkflow,
  getProject,
  getWorkflow,
  getWorkflowPalette,
  listDataTypes,
  listDataTypeReferences,
  listTables,
  listTableDesignHints,
  createTable,
  replaceTable,
  deleteTable,
  listResources,
  listEnums,
  createEnum,
  updateEnum,
  canDeleteEnum,
  deleteEnum,
  listExternalTools,
  createExternalTool,
  updateExternalTool,
  deleteExternalTool,
  listRuleSets,
  createRuleSet,
  updateRuleSet,
  deleteRuleSet,
  createResource,
  deleteResource,
  listEndpoints,
  listEnvironmentVariables,
  listPredefinedDataTypes,
  listProjects,
  listServiceDependencies,
  listServices,
  listWorkflows,
  loadWorkflowCanvas,
  PROJECT_ARCHITECTURES,
  searchProject,
  storeWorkflowCanvas,
  updateDataType,
  updateEndpoint,
  updateEnvironmentVariable,
  updateService,
  updateWorkflow,
  type CanDelete,
  type DataType,
  type Endpoint,
  type EnvironmentVariable,
  type Service,
  type Workflow,
  type WorkflowPalette,
  type DataTypeFieldInput,
  type EndpointInput,
  type TableColumn,
  type Table,
  exportFileCount,
  getExport,
  listCatalogPlugins,
  listPlugins,
  listPluginVersions,
  listHistory,
  listVersions,
  getVersion,
  restoreVersion,
  HISTORY_ENTITY_TYPES,
  startExport,
  updatePlugin,
  removePlugin,
  type ProcessOwner,
} from "./api";
import { buildDefaultLinks, editWorkflow, emptyWorkflowGraph, EVENT_TYPES, mapLinkNames, type NewStep, type ServiceOwners, type WorkflowChange } from "./workflow-doc";

// Compact, not pretty-printed. Every byte here is a token in the client's context.
// The indentation of a nested project graph is a third of it.
export const json = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
});

// A denied read and a rejected write are answers, not crashes.
// The client must be able to say "you may not" or "the service refused this payload" instead of dropping the conversation.
// 401/403 stay `refused:`; every other status is `rejected:`.
export const guard = async (run: () => Promise<unknown>) => {
  try {
    return json(await run());
  } catch (error) {
    if (!(error instanceof GenaraApiError)) throw error;
    const label = error.status === 401 || error.status === 403 ? "refused" : "rejected";
    return {
      content: [{ type: "text" as const, text: `${label}: ${error.message}` }],
      isError: true,
    };
  }
};

const describeReferences = (check: CanDelete): string =>
  check.references
    .map((group) => `${group.label}: ${group.items.map((item) => item.label).join(", ")}`)
    .join(" | ");

/** The most characters a tool description may have; longer text belongs in details, which help serves. */
export const DESCRIPTION_LIMIT = 200;

export const SERVER_INSTRUCTIONS = [
  "Ids come from list_projects, list_services and search; never invent one.",
  "A tool description is kept short: help(topic: tool name) returns the full text of those that have one.",
  "Most tools take responseFormat: \"concise\" answers with ids, names and what a follow-up call needs, without descriptions, timestamps or nested detail; the default \"detailed\" answers in full.",
  "Prefer \"concise\" to find an id, check that something exists, count or list names; use \"detailed\" when the answer says what something does or is for, since only detailed has descriptions, and read the one entry in \"detailed\" right before update_data_type or replace_table, because concise drops nested detail such as field constraints.",
  "An answer is JSON or, when that is clearly shorter, TOON: a list of like objects reads `name[count]{key1,key2}:` followed by one comma-separated row per item; null in a row means the field is not set, so leave it out when you write.",
  "list_endpoints and list_processes need a serviceId, so call list_services first.",
  "Every create_ tool takes a list, one element or many, and answers per element in input order; a failing element does not stop the rest.",
  "A reference in a create may be an id or the name of an element that already exists, so create services before the endpoints that name them.",
  "A column takes unique: true for a unique value.",
  "list_data_types can be very large on a big project: view \"summary\" answers overviews and unused types in one small call, search finds one type, and the full list can be read from the saved result file in pieces.",
  "update_data_type replaces the whole field list: read the type first and send every field you keep.",
  "A data type or endpoint that is still referenced cannot be deleted: check_references names what holds it; for an endpoint, clear its responseDataTypes with update_endpoint first.",
  "Only the workflow actor \"World\" makes an endpoint public; an actor with any other name is just a named caller.",
].join(" ");

// A process runs on exactly one service.
const buildOwner = ({ serviceId }: { serviceId: string }): ProcessOwner => ({ serviceId });

// can-delete before delete. The service would reject a referenced entry anyway.
// Only this way does the caller learn WHAT holds it.
const deleteChecked = (
  what: string,
  check: () => Promise<CanDelete>,
  remove: () => Promise<unknown>,
) =>
  guard(async () => {
    const references = await check();
    if (!references.canDelete) {
      throw new GenaraApiError(
        409,
        `${what} is still referenced by ${describeReferences(references)} — nothing was deleted`,
      );
    }
    return remove();
  });

// Shape only: project-service checks the values and the min/max pairs.
const count = z.number().int().min(0);
const fieldConstraintsSchema = z.object({
  minLength: count.optional(),
  maxLength: count.optional(),
  pattern: z.string().max(500).optional().describe("A regular expression the text must match."),
  startsWith: z.string().max(200).optional().describe("Text the value must start with, matched literally."),
  endsWith: z.string().max(200).optional().describe("Text the value must end with, matched literally."),
  includes: z.string().max(200).optional().describe("Text the value must contain, matched literally."),
  format: z.enum(FIELD_CONSTRAINT_FORMATS).optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  exclusiveMinimum: z.number().optional(),
  exclusiveMaximum: z.number().optional(),
  multipleOf: z.number().positive().optional(),
  minItems: count.optional(),
  maxItems: count.optional(),
  uniqueItems: z.boolean().optional(),
});

const enumValueSchema = z.union([z.string().min(1).max(100), z.number().int()]);
const enumValuesSchema = z.array(enumValueSchema).min(1).max(200);

const dataTypeFieldSchema = z.object({
  name: z.string().describe("Field name, a valid identifier (letters, digits, underscore)."),
  type: z
    .string()
    .describe(
      "A NAME, not an id: either a predefined type from list_field_types or another data type of the same project.",
    ),
  isRequired: z.boolean().describe("false: the field may be absent."),
  isNullable: z
    .boolean()
    .optional()
    .describe("true: the value may be null, apart from may be absent. Omit to keep the stored one; new fields default to false."),
  isArray: z.boolean(),
  description: z.string().max(500).optional(),
  constraints: fieldConstraintsSchema
    .nullable()
    .optional()
    .describe(
      "Validation as JSON Schema keywords; text rules for text types, number rules for numbers, item rules for arrays. " +
        'A DATE field takes only format "date": a date without a time of day. ' +
        "They stay when the declaration style changes; a style that cannot render one leaves it out. " +
        "Omit to keep the stored ones, null clears them.",
    ),
  enumId: z
    .string()
    .nullable()
    .optional()
    .describe("An enum id or name: the field takes its values from it. Omit to keep the stored one, null clears it (and enumValues)."),
  enumValues: enumValuesSchema.nullable().optional().describe("A subset of the enum's values this field allows; omit for all of them."),
  ruleSetId: z
    .string()
    .nullable()
    .optional()
    .describe(
      "A rule set id or name; its field type must be this field's type. The field follows the set, and its own constraints apply on top. " +
        "Omit to keep the stored set, null leaves it.",
    ),
});

const ruleSetShape = {
  name: z.string().min(1).max(100).describe("Unique in the project, case does not count."),
  fieldType: z
    .string()
    .min(1)
    .max(100)
    .describe("The field type the set is for, as list_data_types names it (e.g. STRING, or a data type's name); only fields of this type can follow it."),
  description: z.string().max(500).nullable().optional(),
  constraints: fieldConstraintsSchema.describe("The rules, as JSON Schema keywords like a field's constraints."),
  suggestFor: z
    .array(z.string().min(1).max(100))
    .max(20)
    .optional()
    .describe("Field names the editor offers this set for first; empty means never."),
};

// Same alphabet the project service accepts for ids.
const columnIdPattern = /^[a-zA-Z0-9\-_]+$/;

const tableColumnSchema = z.object({
  id: z.string().regex(columnIdPattern, 'Letters, digits, - and _ only').optional().describe("The column's id. Left out, a column keeps the stored id of its name (replace_table) or gets a new one. foreignKeys and indexes may name columns by name instead."),
  name: z.string().describe("Lower-case SQL identifier (snake_case): letter or underscore first, then letters, digits, underscores; 63 at most. camelCase is renamed (bookId becomes book_id)."),
  type: z
    .string()
    .describe("One of text, uuid, integer, bigint, boolean, decimal, float8 (double precision), timestamptz, date, jsonb, bytea."),
  nullable: z.boolean().optional(),
  listType: z.string().optional().describe("A list type an installed persistence plugin offers, as <pluginId>/<id>. Without one, a list is a table of its own."),
  primaryKey: z.boolean().optional().describe("Every column with primaryKey forms the key; at least one, never nullable."),
  unique: z.boolean().optional().describe("true: no two rows share a value here, such as an email or ISBN; short for a one-column unique index."),
  default: z.string().max(200).optional().describe("A database default such as now() or 0."),
  description: z.string().max(500).nullable().optional().describe("On replace_table: left out keeps the stored description of the column with the same id, null clears it."),
  enumId: z.string().optional().describe("An enum id or name: the column takes its values from it, as a CHECK. Type text for a string enum, integer or bigint for a number enum."),
  enumValues: enumValuesSchema.optional().describe("A subset of the enum's values this column allows; omit for all of them."),
});

const tableForeignKeySchema = z.object({
  columnIds: z.array(z.string()).min(1).describe("Own columns, by id or name."),
  targetTableId: z.string().describe("The target table, by id from list_tables or by its name, in this or another database."),
  targetColumnIds: z.array(z.string()).optional().describe("The target's whole primary key in column order, by id or name; left out, the target's primary key."),
  onDelete: z
    .enum(["Cascade", "Restrict", "NoAction", "SetNull"])
    .optional()
    .describe("Only inside one database; a reference into another database is logical and takes none."),
});

const tableIndexSchema = z.object({
  name: z.string().optional().describe("Optional index name, a lower-case SQL identifier; unique in the table."),
  unique: z.boolean().describe("true makes it a unique constraint."),
  columns: z
    .array(
      z.object({
        columnId: z.string().describe("An own column, by id or name."),
        direction: z.enum(["asc", "desc"]).optional().describe("Defaults to asc."),
      }),
    )
    .min(1)
    .describe("Own columns in index order."),
});

const enumMemberSchema = z.object({
  name: z.string().max(100).describe("The member's name in generated code, e.g. Login; letters, digits, spaces, dashes, dots, underscores."),
  value: enumValueSchema.describe("What is stored and sent: text for a string enum, a whole number for a number enum. Unique in the enum."),
  description: z.string().max(500).optional(),
});

const enumShape = {
  name: z.string().max(100),
  description: z.string().max(500).optional(),
  kind: z.enum(["string", "number"]).describe("string stores text (column type text), number stores whole numbers (column type integer or bigint)."),
  members: z.array(enumMemberSchema).min(1).max(200),
};

const partialEnumShape = {
  name: enumShape.name.optional(),
  description: z.string().max(500).nullable().optional(),
  kind: enumShape.kind.optional(),
  members: enumShape.members.optional().describe("Replaces the whole member list when given."),
};

const partialTableShape = {
  name: z.string().max(63).optional(),
  description: z.string().max(500).nullable().optional().describe("null clears the description."),
  columns: z.array(tableColumnSchema).min(1).optional().describe("Replaces the whole column list when given; every column is sent in full, only a left-out description is kept per column id."),
  foreignKeys: z.array(tableForeignKeySchema).optional().describe("Replaces all foreign keys when given; [] removes them."),
  indexes: z.array(tableIndexSchema).optional().describe("Replaces all indexes when given; [] removes them."),
};

const tableShape = {
  name: z.string().max(63),
  description: z.string().max(500).optional(),
  columns: z.array(tableColumnSchema).min(1),
  foreignKeys: z.array(tableForeignKeySchema).default([]),
  indexes: z
    .array(tableIndexSchema)
    .optional()
    .describe("Unique constraints and indexes."),
};

// Genara reads path parameters as `:name` segments. The frontend's parsePathParams matches /:([A-Za-z0-9_]+)/ and nothing else.
// Curly braces pass the service's character whitelist but are stored as literal text.
// They give no parameter, no chip in the UI, and nothing for the code generator to bind.
// This code refuses them instead of silently accepting them.
const endpointPathSchema = z
  .string()
  .max(300)
  .refine((value) => !/[{}]/.test(value), {
    message: "path parameters are `:name` segments, e.g. /:id/manifest — never /{id}/manifest",
  })
  // path-to-regexp 8 treats everything before the colon as a literal, so /api:slug matches
  // /apiVALUE and never /api/VALUE (measured in the frontend, 2026-08-17).
  .refine((value) => !/[A-Za-z0-9_\-.]:/.test(value), {
    message: "a path parameter must start its own segment: /:id, not /api:id",
  })
  .describe(
    'Relative to the service baseUrl and starting with "/". A parameter is its OWN segment written as :name — /:id/manifest, /:userId/tracks/:trackId. Curly braces are rejected.',
  );

const httpMethodSchema = z.enum(["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"]);

const responseDataTypeSchema = z.object({
  dataTypeId: z.string().optional().describe("A data type id or name, or with isPredefinedDataType the name of a predefined type such as STRING or INTEGER (see list_field_types). Leave it out for a response without a body, such as 204."),
  isPredefinedDataType: z.boolean().optional().describe("True when dataTypeId names a predefined type: the endpoint then answers with that plain value, a list of it with isArray."),
  httpStatusCode: z.number().int().min(100).max(599),
  isArray: z.boolean().optional(),
});

const endpointShape = {
  description: z
    .string()
    .max(500)
    .optional()
    .describe("Start with who may call it: public, signed-in users, or internal (service-to-service) only."),
  queryParamDatatypeId: z.string().optional().describe("A data type id or name, as are the other *DatatypeId fields."),
  pathParamDatatypeId: z.string().optional().describe("Its fields are the :name segments of path, such as a field id for /:id."),
  bodyDatatypeId: z.string().optional().describe("Only for POST, PUT and PATCH."),
  headerDatatypeId: z.string().optional(),
  formDatatypeId: z.string().optional().describe("Only for POST, PUT and PATCH."),
  responseDataTypes: z.array(responseDataTypeSchema).optional(),
};

// A value never leaves this server, not even one the caller just wrote.
// It lives in the database in clear text, so the answer is the SHAPE of a variable, never its content.
const withoutValues = (variable: EnvironmentVariable) => ({
  id: variable.id,
  key: variable.key,
  kind: variable.kind,
  ...(variable.fileName ? { fileName: variable.fileName } : {}),
  masked: variable.masked ?? false,
  appliesToFutureServices: variable.appliesToFutureServices,
  serviceIds: variable.serviceIds ?? [],
  hasProjectDefault: variable.value !== null && variable.value !== undefined,
  servicesWithOwnValue: Object.keys(variable.overrides ?? {}),
});

// Five-field cron; names and @macros are refused, as the specification does.
const cronScheduleSchema = z
  .string()
  .refine(isCronSchedule, "Five-field cron, e.g. \"30 3 * * *\"; no names or @macros.")
  .describe("Five-field cron: minute hour day-of-month month day-of-week.");

const workflowStepSchema = z.union([
  z.object({ kind: z.literal("endpoint"), refId: z.string().describe("Endpoint id from list_endpoints, or \"METHOD /path\" when only one endpoint has it.") }),
  z.object({ kind: z.literal("process"), refId: z.string().describe("Process id or name.") }),
  z.object({
    kind: z.literal("event"),
    refId: z.string().describe("Event id or name."),
    eventType: z.enum(EVENT_TYPES).optional().describe("Defaults to start."),
  }),
  z.object({ kind: z.literal("actor"), name: z.string().min(1).max(100) }),
  z.object({ kind: z.literal("cronJob"), refId: z.string().describe("Cron job id or name. Its arrows to processes say what it starts.") }),
  z.object({ kind: z.literal("database"), refId: z.string().describe("Database id or name.") }),
  z.object({
    kind: z.literal("externalTool"),
    refId: z.string().describe("Tool id or name."),
    endpointKey: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/)
      .optional()
      .describe("An endpoint the tool's plugin declares (see list_catalog_plugins, externalTool.endpoints); omit for the tool as a whole."),
  }),
  z.object({ kind: z.literal("service"), refId: z.string().describe("Service id or name. A whole service: an actor's arrow makes it public, another service's arrow allows that service to call it.") }),
]);

const linkEndSchema = z.union([z.number().int().min(0), z.string()]);

const workflowLinkSchema = z.object({
  from: linkEndSchema.describe("Index into this call's steps, or the id of an element already in the workflow. A name that one step or drawn element has (an actor's name, a reference as given) works too."),
  to: linkEndSchema.describe("Same as from. An arrow means: from calls or triggers to."),
  access: z
    .enum(["read", "readwrite"])
    .optional()
    .describe("Only on an arrow into a database: what the service of from may do there. Defaults to readwrite."),
});

type WorkflowStepInput = z.infer<typeof workflowStepSchema>;

const toStep = (step: WorkflowStepInput): NewStep =>
  step.kind === "event" ? { ...step, eventType: step.eventType ?? "start" } : step;

// The canvas shows the label and the reference; position is layout, and a caller that wants to
// move nodes has the canvas for it.
const slimWorkflow = (workflow: Workflow) => ({
  id: workflow.id,
  name: workflow.name,
  ...(workflow.description ? { description: workflow.description } : {}),
  elements: workflow.elements.map(({ id, type, label, refId, eventType, schedule, timezone, missing }) => ({
    id,
    type,
    label,
    ...(refId ? { refId } : {}),
    ...(eventType ? { eventType } : {}),
    ...(schedule ? { schedule, timezone } : {}),
    ...(missing ? { missing } : {}),
  })),
  connectors: workflow.connectors.map(({ id, originId, destinationId, access }) => ({
    id,
    from: originId,
    to: destinationId,
    ...(access ? { access } : {}),
  })),
});

// The answer holds only what the caller cannot already know.
// Dropped everywhere: projectId and parentDataTypeId (the caller just sent them), createdAt/updatedAt,
// field.id (no tool takes one), and the echoed dataType object of a response binding.
// The description is what an overview needs; without it a model walks endpoints service by service.
const slimService = (service: Service) => ({
  id: service.id,
  name: service.name,
  ...(service.description ? { description: service.description } : {}),
  ...(service.baseUrl ? { baseUrl: service.baseUrl } : {}),
});

const slimEndpoint = (endpoint: Endpoint) => ({
  id: endpoint.id,
  name: endpoint.name,
  method: endpoint.method,
  path: endpoint.path,
  ...(endpoint.description ? { description: endpoint.description } : {}),
});

type RawField = NonNullable<DataType["fields"]>[number];

// A predefined field already carries its name in dataTypeId ("STRING"); a project type carries a uuid.
// Resolving it means a read can be written straight back, because create/update take NAMES.
const fieldType = (field: RawField, namesById: Map<string, string>): string =>
  field.isPredefinedDataType ? field.dataTypeId : (namesById.get(field.dataTypeId) ?? field.dataTypeId);

const slimDataType = (dataType: DataType, namesById: Map<string, string>) => {
  const fields = dataType.fields ?? [];
  return {
    id: dataType.id,
    name: dataType.name,
    fields: fields.map((field) => ({
      name: field.name,
      type: fieldType(field, namesById),
      isRequired: field.isRequired,
      ...(field.isNullable ? { isNullable: true } : {}),
      isArray: field.isArray,
      ...(field.description ? { description: field.description } : {}),
      ...(field.constraints ? { constraints: field.constraints } : {}),
      ...(field.enumId ? { enumId: field.enumId } : {}),
      ...(field.enumValues ? { enumValues: field.enumValues } : {}),
      ...(field.ruleSetId ? { ruleSetId: field.ruleSetId } : {}),
    })),
  };
};

// A write answers with the identity and the field count only.
// The caller has just sent the content, so echoing it back buys nothing.
const written = (entry: { id: string; name: string; fields?: unknown[] }) => ({
  id: entry.id,
  name: entry.name,
  ...(entry.fields ? { fieldCount: entry.fields.length } : {}),
});

// Mirrors SAFE_SLUG_CHARS (project-specification-ts): lowercase alphanumeric words, hyphens
// between them, none at either end.
const slugify = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const PALETTE_KEYS = {
  endpoint: "endpoints",
  process: "processes",
  event: "events",
  database: "databases",
  service: "services",
  externalTool: "tools",
  cronJob: "cronJobs",
} as const;

// A palette entry names itself by its label; an older project-service leaves out the newer kinds.
const readPaletteEntries = (palette: WorkflowPalette, kind: keyof typeof PALETTE_KEYS) =>
  (palette[PALETTE_KEYS[kind]] ?? []).map((entry) => ({ id: entry.id, name: entry.label }));

// One create call takes at most this many elements; a longer list goes in several calls.
const LIST_LIMIT = 500;

const listOf = <S extends z.ZodRawShape>(shape: S, what: string) => z.array(z.object(shape)).min(1).max(LIST_LIMIT).describe(what);

// Every element failed: an error answer, so a client that only reads isError still notices.
const answerList = (outcomes: Outcome[], extra: Record<string, unknown> = {}) => {
  const answer = { ...buildListAnswer(outcomes), ...extra };
  return answer.created === 0 ? { ...json(answer), isError: true } : json(answer);
};

// The answer of a created element carries its id; the caller sent the rest.
const readId = async (made: Promise<{ id: string }>) => ({ id: (await made).id });

const ENDPOINT_TYPE_FIELDS = ["queryParamDatatypeId", "pathParamDatatypeId", "bodyDatatypeId", "headerDatatypeId", "formDatatypeId"] as const;

const resolveEndpointRefs = async <E extends EndpointInput>(dataTypes: NameIndex, endpoint: E): Promise<E> => {
  const resolved: E = { ...endpoint };
  for (const field of ENDPOINT_TYPE_FIELDS) if (endpoint[field]) resolved[field] = await dataTypes.resolve(endpoint[field]);
  if (endpoint.responseDataTypes)
    resolved.responseDataTypes = await Promise.all(
      endpoint.responseDataTypes.map(async (row) => (row.dataTypeId && !row.isPredefinedDataType ? { ...row, dataTypeId: await dataTypes.resolve(row.dataTypeId) } : row)),
    );
  return resolved;
};

const resolveFieldRefs = (enums: NameIndex, ruleSets: NameIndex, fields: DataTypeFieldInput[]): Promise<DataTypeFieldInput[]> =>
  Promise.all(
    fields.map(async (field) => ({
      ...field,
      ...(field.enumId ? { enumId: await enums.resolve(field.enumId) } : {}),
      ...(field.ruleSetId ? { ruleSetId: await ruleSets.resolve(field.ruleSetId) } : {}),
    })),
  );

const resolveColumnEnums = <C extends Pick<TableColumn, "enumId">>(enums: NameIndex, columns: C[]): Promise<C[]> =>
  Promise.all(columns.map(async (column) => (column.enumId ? { ...column, enumId: await enums.resolve(column.enumId) } : column)));

export type Annotations = {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
};

export type ToolAnswer = Awaited<ReturnType<typeof guard>>;

// `resource` steers registration only — it must not ride along into tools/list.
// A sentence naming the token scope a tool needs ("Needs the history-service:read scope on a token."), with the space before it; nothing else matches.
const SCOPE_SENTENCE = /\s*Needs the [a-z-]+:(?:read|write) scope[^.]*\./g;

const dropScopeSentences = (text: string): string => text.replace(SCOPE_SENTENCE, "");

const withoutResource = <T extends { resource?: string | readonly string[]; details?: string }>(config: T): Omit<T, "resource" | "details"> => {
  const copy = { ...config };
  delete copy.resource;
  delete copy.details;
  return copy;
};

type JsonSchemaConverter = { input: (options: object) => Record<string, unknown>; output: (options: object) => Record<string, unknown> };

// The SDK writes "$schema": the URL of the JSON Schema draft into every tool, once per tool in tools/list; a client reads the draft
// from the protocol version anyway. Only what tools/list shows changes: parsing the arguments is the schema as before.
export const withoutSchemaUrl = <T extends object>(schema: T): T =>
  new Proxy(schema, {
    get(target, property) {
      const value = Reflect.get(target, property, target) as unknown;
      if (property !== "~standard") return value;
      const standard = value as { jsonSchema: JsonSchemaConverter };
      const strip = (convert: (options: object) => Record<string, unknown>) => (options: object) => {
        const copy = { ...convert(options) };
        delete copy.$schema;
        return copy;
      };
      return { ...standard, jsonSchema: { input: strip(standard.jsonSchema.input), output: strip(standard.jsonSchema.output) } };
    },
  });


export const readOnly = { readOnlyHint: true } as const;
export const writes = { readOnlyHint: false, destructiveHint: false } as const;
export const destroys = { readOnlyHint: false, destructiveHint: true, idempotentHint: false } as const;

export type RegisterOptions = {
  /** The backend of one call: read per call, so a sign-in during a session takes effect. */
  readBackend: () => Backend;
  /** A pinned backend: a tool whose sub-service it lacks is not registered. */
  fixed?: Backend;
  /** False keeps a tool unregistered, e.g. for the rights of a token. */
  include?: (annotations: Annotations, resource?: string) => boolean;
  /** Every project the caller may touch; exactly one drops the projectId argument. */
  projects?: readonly string[];
  /** Whether the caller may act on every family of a project at once (copy or delete it). */
  allowsWholeProject?: (verb: "read" | "write") => boolean;
  /** The description of every projectId argument; none by default, the server instructions say where ids come from. */
  projectIdText?: string;
  /** The templates create_project offers; the first is the default. */
  projectTemplates?: readonly [string, ...string[]];
  /** Collects the name of every registered tool. */
  registered?: string[];
  /** False drops the sentences that name a token scope, for a server without tokens. */
  scopeSentences?: boolean;
  /** The list_projects description when no token binds the caller. */
  projectsText?: string;
};

/** Registers the tools every Genara MCP server shares; the returned helpers register more with the same rules. */
export function registerGenaraTools(server: McpServer, options: RegisterOptions) {
  // `bound` = every project the caller may touch; `single` = the one id when there is exactly one.
  const bound = options.projects;
  const single = bound && bound.length === 1 ? bound[0] : undefined;
  const { fixed, registered } = options;
  const creds = options.readBackend;
  const allowsWholeProject = options.allowsWholeProject ?? (() => true);
  const projectIdField = options.projectIdText ? z.string().describe(options.projectIdText) : z.string();
  const templates = options.projectTemplates ?? ["blank"];

  // The long text of a tool whose description is one short paragraph; help hands it out on request.
  const helpTexts = new Map<string, string>();

  const shapeTexts = <T extends { description: string; details?: string }>(config: T): T =>
    options.scopeSentences === false
      ? { ...config, description: dropScopeSentences(config.description), ...(config.details ? { details: dropScopeSentences(config.details) } : {}) }
      : config;

  // Registration time, not call time: an unregistered tool does not exist for the model, so it never proposes what it cannot do.
  const skip = (annotations: Annotations, resource?: string | readonly string[]) =>
    (Array.isArray(resource) ? resource : [resource]).some((family) => options.include?.(annotations, family) === false);

  function tool<S extends z.ZodRawShape>(
    name: string,
    config: {
      title: string;
      description: string;
      inputSchema: S;
      annotations: Annotations;
      resource?: string | readonly string[];
      details?: string;
      concise?: (value: unknown) => unknown;
    },
    handler: (args: z.infer<z.ZodObject<S>>) => Promise<ToolAnswer>,
  ): void {
    config = shapeTexts(config);
    if (skip(config.annotations, config.resource)) return;
    const { concise, ...listed } = config;
    const offered = offersResponseFormat(name);
    const shape = acceptJsonText(offered ? { ...config.inputSchema, responseFormat: responseFormatField } : config.inputSchema);
    server.registerTool(name, { ...withoutResource(listed), inputSchema: withoutSchemaUrl(z.object(shape)) }, async (args) => {
      const { responseFormat, ...rest } = args as z.infer<z.ZodObject<S>> & { responseFormat?: ResponseFormat };
      const answer = await handler(rest as z.infer<z.ZodObject<S>>);
      return encodeAsToonIfShorter(responseFormat === "concise" ? shapeAnswer(answer, concise) : answer);
    });
    if (config.details) helpTexts.set(name, config.details);
    registered?.push(name);
  }

  // Not for a bound token: it has its project(s) already, and making a new one would be a
  // project outside the binding.
  const unboundTool: typeof tool = (name, config, handler) => {
    if (bound) return;
    tool(name, config, handler);
  };

  const outsideBinding = (projectId: string): ToolAnswer => ({
    content: [
      {
        type: "text" as const,
        text: `refused: this token is bound to ${bound!.length} projects and "${projectId}" is not one of them — call list_projects for the ids`,
      },
    ],
    isError: true,
  });

  function projectTool<S extends z.ZodRawShape>(
    name: string,
    config: {
      title: string;
      description: string;
      inputSchema: S;
      annotations: Annotations;
      resource?: string | readonly string[];
      details?: string;
      concise?: (value: unknown) => unknown;
    },
    handler: (args: z.infer<z.ZodObject<S>> & { projectId: string }) => Promise<ToolAnswer>,
  ): void {
    config = shapeTexts(config);
    if (skip(config.annotations, config.resource)) return;
    const { concise, ...listed } = config;
    const shape = acceptJsonText(offersResponseFormat(name) ? { ...config.inputSchema, responseFormat: responseFormatField } : config.inputSchema);
    const inputSchema = withoutSchemaUrl(single ? z.object(shape) : z.object({ projectId: projectIdField, ...shape }));
    server.registerTool(name, { ...withoutResource(listed), inputSchema }, async (args) => {
      const { responseFormat, ...rest } = args as { projectId?: string; responseFormat?: ResponseFormat };
      const projectId = single ?? (rest as { projectId: string }).projectId;
      if (bound && !single && !bound.includes(projectId)) return outsideBinding(projectId);
      const answer = await handler({ ...(rest as z.infer<z.ZodObject<S>>), projectId });
      return encodeAsToonIfShorter(responseFormat === "concise" ? shapeAnswer(answer, concise) : answer);
    });
    if (config.details) helpTexts.set(name, config.details);
    registered?.push(name);
  }

  // Bound to one project: not registered, the token has nothing to choose from. Bound to
  // several: registered, but it lists only those — the others must stay unknown to the model.
  if (!single)
    tool(
      "list_projects",
      {
        title: "List projects",
        description: bound
          ? "The projects this token is bound to — every other tool needs one of these ids."
          : (options.projectsText ?? "Every project the signed-in user can open."),
        inputSchema: {},
        annotations: readOnly,
      },
      async () =>
        guard(async () => {
          const { data } = await listProjects(creds());
          const visible = bound
            ? data.filter((project) => bound.includes(project.id) || bound.includes(project.slug))
            : data;
          return visible.map(({ id, name, slug, description }) => ({ id, name, slug, description }));
        }),
    );

  projectTool(
    "update_project",
    {
      title: "Update a project",
      description:
        "Changes the name or the description of the project. Send only the fields that change. The address (slug) cannot be changed from here.",
      inputSchema: { name: z.string().min(1).max(200).optional(), description: z.string().max(1000).optional() },
      annotations: { ...writes, idempotentHint: true },
    },
    async ({ projectId, ...input }) =>
      guard(async () => {
        const updated = await updateProject(creds(), projectId, input);
        return { id: updated.id, name: updated.name, slug: updated.slug };
      }),
  );

  // A bound token has its project already.
  unboundTool(
    "create_project",
    {
      title: "Create a project",
      description: "Creates a project and returns its id. slug defaults to the hyphenated name and cannot be changed.",
      details:
        "Creates a project and returns its id, which every other tool needs. slug is derived from the name when omitted: lowercase words joined by hyphens. The address (slug) cannot be changed from here; update_project changes name and description.",
      inputSchema: {
        name: z.string().max(200),
        slug: z
          .string()
          .max(200)
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lowercase words joined by hyphens, e.g. my-project")
          .optional()
          .describe("Defaults to the name, slugified."),
        description: z.string().max(1000).optional(),
        architecture: z.enum(PROJECT_ARCHITECTURES).optional().describe("Defaults to microservice."),
        template: z.enum(templates).optional().describe(`Defaults to ${templates[0]}.`),
      },
      annotations: writes,
    },
    async ({ name, slug, ...input }) =>
      guard(async () => {
        const project = await createProject(creds(), { name, slug: slug ?? slugify(name), ...input });
        return { id: project.id, name: project.name, slug: project.slug };
      }),
  );

  projectTool(
    "get_project",
    {
      title: "Read a project",
      description: "Name, slug, description and architecture of one project.",
      inputSchema: {},
      annotations: readOnly,
    },
    async ({ projectId }) => guard(() => getProject(creds(), projectId)),
  );

  // Whole-project reach, so no single family is enough: a token narrowed to services:write must
  // not be able to remove the project those services live in.
  if (allowsWholeProject("write"))
    projectTool(
      "delete_project",
      {
        title: "Delete a project",
        description:
          "Deletes a whole project with everything in it. The owner can restore it for a grace period, after which it is gone for good. Ask the user before calling this.",
        inputSchema: {},
        annotations: destroys,
      },
      async ({ projectId }) =>
        guard(async () => {
          // Resolves a slug to the id the DELETE route needs, and names what was removed.
          const project = await getProject(creds(), projectId);
          await deleteProject(creds(), project.id);
          return { deleted: true, id: project.id, name: project.name, slug: project.slug };
        }),
    );

  tool(
    "list_field_types",
    {
      title: "List predefined field types",
      description:
        "The predefined type names a data type field may use. Any other data type of the same project is also a valid field type, by name.",
      inputSchema: {},
      annotations: readOnly,
    },
    async () =>
      guard(async () => {
        const types = await listPredefinedDataTypes(creds());
        return types.map(({ name, label }) => ({ name, label }));
      }),
  );

  projectTool(
    "list_services",
    {
      title: "List services",
      description: "The services of a project with their description and base URL; enough to summarize them. The ids go to list_endpoints.",
      inputSchema: {},
      annotations: readOnly,
      resource: "services",
    },
    async ({ projectId }) =>
      guard(async () => (await listServices(creds(), projectId)).map(slimService)),
  );

  projectTool(
    "list_data_types",
    {
      title: "List data types",
      description: 'The data types of a project. The full view lists every field and gets large; view "summary" gives one line per type with its field count and what uses it. search turns a name into its id.',
      details: "The data types of a project. The full view includes every field and gets very large on a big project; view \"summary\" gives one line per type: name, field count and what uses it (services via their endpoints, other data types, events, derived types), or \"unused\". Names are unique in a project; search turns one into its id.",
      inputSchema: {
        view: z
          .enum(["full", "summary"])
          .optional()
          .describe('"full" (default) lists every field with ids; "summary" is one short line per type and says what uses it.'),
      },
      annotations: readOnly,
      resource: "data-types",
    },
    async ({ projectId, view }) =>
      guard(async () => {
        if (view === "summary") {
          const [dataTypes, references] = await Promise.all([
            listDataTypes(creds(), projectId),
            listDataTypeReferences(creds(), projectId),
          ]);
          // Lines, not objects: 38 types fit in about 1,800 characters, a model's tool result keeps them whole.
          return dataTypes.map((dataType) => {
            const usedBy = references[dataType.id] ?? [];
            const fields = dataType.fields?.length ?? 0;
            return `${dataType.name} (${fields} fields): ${usedBy.length > 0 ? `used by ${usedBy.join(", ")}` : "unused"}`;
          });
        }
        const dataTypes = await listDataTypes(creds(), projectId);
        const namesById = new Map(dataTypes.map((dataType) => [dataType.id, dataType.name]));
        return dataTypes.map((dataType) => slimDataType(dataType, namesById));
      }),
  );

  projectTool(
    "list_tables",
    {
      title: "List tables",
      description: "The tables of a project (relational databases only), each with its databaseId.",
      details:
        "The tables of a project (relational databases only; collections of a collection database are not listed here). Each belongs to one relational database (databaseId, see list_databases). Data types are the API contract and stay separate.",
      inputSchema: {},
      annotations: readOnly,
      resource: "tables",
    },
    async ({ projectId }) => guard(async () => await listTables(creds(), projectId)),
  );

  projectTool(
    "list_table_design_hints",
    {
      title: "List table design hints",
      description: "Advice on a project's tables (columns that point nowhere, repeated columns, lists in a cell, ...); nothing is changed. Apply a hint's fixes with replace_table or create_table.",
      details:
        "Advice on the tables of a project, the same hints the table editor shows: a column that points nowhere (name ends in _id, no foreign key), a column repeated in unrelated tables, a copied value, a yes/no stored as another type, a list in one cell, a column named like an enum. Advice only, nothing is changed. Each hint names its table and column, fixes name columns by id, and each hint lists every fix that applies (set-type, set-reference, create-reference-table, extract-list, set-enum, drop-column); a hint without fixes has none. Apply a fix yourself with replace_table (and create_table for create-reference-table or extract-list).",
      inputSchema: {},
      annotations: readOnly,
      resource: "tables",
    },
    async ({ projectId }) => guard(async () => await listTableDesignHints(creds(), projectId)),
  );

  projectTool(
    "create_table",
    {
      title: "Create tables",
      description: "Adds tables to relational databases, in order; a foreign key may name a table of this call. A key into another database is only a logical reference (no onDelete).",
      details:
        "Adds tables, each to one relational database (kind relational), in list order. databaseId, enumId and a foreign key's targetTableId may be ids or names; a foreign key may name a table created earlier in the same list. A foreign key into a table of another database is a logical reference: no database checks it and it takes no onDelete.",
      inputSchema: {
        databaseId: z.string().optional().describe("A database id or name for every table that names none."),
        tables: listOf({ databaseId: z.string().optional().describe("A database id or name; left out, the databaseId next to tables."), ...tableShape }, "The tables to add, one or many."),
      },
      annotations: writes,
      resource: "tables",
    },
    async ({ projectId, databaseId: sharedDatabase, tables }) => {
      const databases = buildNameIndex(() => listResources(creds(), projectId, "databases"));
      const enums = buildNameIndex(() => listEnums(creds(), projectId));
      let known: Table[] | undefined;
      const renamed: string[] = [];
      const named = tables.map((given) => {
        const fixed = renameToSql(given);
        renamed.push(...fixed.renamed);
        return fixed.table;
      });
      const outcomes = await createEach(named, (table) => table.name, async ({ databaseId: ownDatabase, ...table }) => {
        const databaseId = ownDatabase ?? sharedDatabase;
        if (!databaseId) throw new GenaraApiError(400, "databaseId: send it on the table or once next to tables");
        known ??= await listTables(creds(), projectId);
        const resolved = resolveTableRefs({ ...table, columns: await resolveColumnEnums(enums, table.columns) }, [], known);
        const made = await createTable(creds(), projectId, { ...resolved, databaseId: await databases.resolve(databaseId), columns: resolved.columns ?? [], foreignKeys: resolved.foreignKeys ?? [] });
        known.push(made);
        return { id: made.id };
      });
      const note = buildRenameNote(renamed);
      return answerList(outcomes, note ? { note } : {});
    },
  );

  projectTool(
    "replace_table",
    {
      title: "Replace a table",
      description: "Changes one table; what you leave out stays. WARNING: `columns` REPLACES the whole column list (foreignKeys and indexes too when given): read the table with list_tables first.",
      details:
        "Changes one table; what you leave out stays as stored. description null clears the description. WARNING: `columns` REPLACES the whole column list, `foreignKeys` and `indexes` replace their lists when given — read the table with list_tables first and send every column you want to keep. A column sent without id keeps the stored id of its name, so foreign keys and indexes that point at it stay valid. Only a column's description survives when left out (matched by column id); null clears it.",
      inputSchema: { tableId: z.string(), ...partialTableShape },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
      resource: "tables",
    },
    async ({ projectId, tableId, ...given }) =>
      guard(async () => {
        const { table: input, renamed } = renameToSql(given);
        const tables = await listTables(creds(), projectId);
        const current = tables.find((each) => each.id === tableId);
        const enums = buildNameIndex(() => listEnums(creds(), projectId));
        const columns = input.columns && (await resolveColumnEnums(enums, input.columns));
        const table = await replaceTable(creds(), projectId, tableId, resolveTableRefs({ ...input, ...(columns && { columns }) }, current?.columns ?? [], tables, current?.indexes ?? []));
        const note = buildRenameNote(renamed);
        return { id: table.id, name: table.name, columnCount: table.columns.length, ...(note && { note }) };
      }),
  );

  projectTool(
    "delete_table",
    {
      title: "Delete a table",
      description: "Removes a table. Refused while another table still has a foreign key to it.",
      inputSchema: { tableId: z.string() },
      annotations: destroys,
      resource: "tables",
    },
    async ({ projectId, tableId }) =>
      guard(async () => {
        const table = await deleteTable(creds(), projectId, tableId);
        return { deleted: table.id, name: table.name };
      }),
  );

  projectTool(
    "list_enums",
    {
      title: "List enums",
      description: "The enums of a project (kind string or number, members with name and stored value); columns and data type fields reference one by enumId.",
      details:
        "The enums of a project: named sets of constants, each with a kind (string or number) and members (name plus the stored value). A table column (enumId) and a data type field (enumId) reference an enum instead of copying its values, so a change here reaches both.",
      inputSchema: {},
      annotations: readOnly,
      resource: "data-types",
    },
    async ({ projectId }) => guard(async () => await listEnums(creds(), projectId)),
  );

  projectTool(
    "create_enum",
    {
      title: "Create enums",
      description: "Adds enums: kind string or number, members with a unique name and value. The value is the identity. Reference one with enumId.",
      details:
        "Adds enums. kind string takes text values, kind number whole numbers; every member has a name (for the code) and a value (what is stored), both unique. The value is the identity: renaming a member never touches stored rows. Reference an enum by id or name with enumId on a column (create_table) or a data type field.",
      inputSchema: { enums: listOf(enumShape, "The enums to add, one or many.") },
      annotations: writes,
      resource: "data-types",
    },
    async ({ projectId, enums }) =>
      answerList(await createEach(enums, (entry) => entry.name, (entry) => readId(createEnum(creds(), projectId, entry)))),
  );

  projectTool(
    "update_enum",
    {
      title: "Update an enum",
      description: "Changes one enum. WARNING: `members` REPLACES the whole list: read it with list_enums first. Refused when a column or field would no longer fit.",
      details:
        "Changes one enum. WARNING: `members` REPLACES the whole list — read the enum with list_enums first and send every member you want to keep. Refused while a column or field that names the enum would be left with a value or column type it no longer fits (a removed value, a kind change).",
      inputSchema: { enumId: z.string(), ...partialEnumShape },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
      resource: "data-types",
    },
    async ({ projectId, enumId, ...input }) =>
      guard(async () => {
        const updated = await updateEnum(creds(), projectId, enumId, input);
        return { id: updated.id, name: updated.name, memberCount: updated.members.length };
      }),
  );

  projectTool(
    "delete_enum",
    {
      title: "Delete an enum",
      description: "Removes an enum. Refuses with the referencing columns and fields when something still names it.",
      inputSchema: { enumId: z.string() },
      annotations: destroys,
      resource: "data-types",
    },
    async ({ projectId, enumId }) =>
      deleteChecked(
        "the enum",
        () => canDeleteEnum(creds(), projectId, enumId),
        () => deleteEnum(creds(), projectId, enumId),
      ),
  );

  projectTool(
    "list_external_tools",
    {
      title: "List external tools",
      description: "The external tools of a project (tools we only run, e.g. GitLab CE). A plugin installed on one (update_plugin toolIds) gives it the rest.",
      details:
        "The external tools of a project: tools we only run, such as GitLab CE. A tool is a name and a description; the plugin installed on it (update_plugin toolIds) gives it the rest. Workflows draw who may reach it and what it may call (step kind externalTool).",
      inputSchema: {},
      annotations: readOnly,
      resource: "external-tools",
    },
    async ({ projectId }) => guard(async () => await listExternalTools(creds(), projectId)),
  );

  projectTool(
    "create_external_tool",
    {
      title: "Create external tools",
      description: "Adds external tools (lower-case letters, digits, dashes; unique among the services). One does nothing until a plugin is installed on it and a workflow draws an arrow.",
      details:
        "Adds external tools. Name: lower-case letters, digits and dashes, starting with a letter; also unique among the services, since a tool is a workload next to them. A tool does nothing until a plugin is installed on it and a workflow draws an arrow. Object storage (a bucket) is such a tool: install a storage plugin on it; an arrow into a tool carries no access level, the plugin's configuration decides who may do what.",
      inputSchema: { tools: listOf({ name: z.string().min(2).max(63), description: z.string().max(500).optional() }, "The tools to add, one or many.") },
      annotations: writes,
      resource: "external-tools",
    },
    async ({ projectId, tools }) =>
      answerList(await createEach(tools, (entry) => entry.name, (entry) => readId(createExternalTool(creds(), projectId, entry)))),
  );

  projectTool(
    "update_external_tool",
    {
      title: "Update an external tool",
      description: "Renames an external tool or changes its description; send only what changes.",
      details:
        "Renames an external tool or changes its description. Send only the fields that change; description null clears it. The name follows the create_external_tool rules, and a plugin installed on the tool keeps working under the new name.",
      inputSchema: { id: z.string().describe("Tool id from list_external_tools."), name: z.string().min(2).max(63).optional(), description: z.string().max(500).nullable().optional() },
      annotations: { ...writes, idempotentHint: true },
      resource: "external-tools",
    },
    async ({ projectId, id, ...input }) =>
      guard(async () => {
        const tool = await updateExternalTool(creds(), projectId, id, input);
        return { id: tool.id, name: tool.name };
      }),
  );

  projectTool(
    "delete_external_tool",
    {
      title: "Delete an external tool",
      description: "Removes an external tool. Refused while it appears in a workflow or a plugin is installed on it.",
      inputSchema: { id: z.string() },
      annotations: destroys,
      resource: "external-tools",
    },
    async ({ projectId, id }) =>
      guard(async () => {
        const tool = await deleteExternalTool(creds(), projectId, id);
        return { deleted: tool.id, name: tool.name };
      }),
  );

  projectTool(
    "list_rule_sets",
    {
      title: "List rule sets",
      description: "The rule sets of a project: validation rules for one field type that fields follow (ruleSetId). usedBy names the fields.",
      details:
        "The rule sets of a project: named validation rules for one field type that fields follow (ruleSetId on a data type field). usedBy names the fields that follow each set.",
      inputSchema: {},
      annotations: readOnly,
      resource: "data-types",
    },
    async ({ projectId }) => guard(async () => await listRuleSets(creds(), projectId)),
  );

  projectTool(
    "create_rule_set",
    {
      title: "Create rule sets",
      description: "Adds rule sets. Give fields a set's id or name as ruleSetId to make them follow it.",
      details:
        "Adds rule sets. Give fields a set's id or name as ruleSetId (create_data_type, update_data_type) to make them follow it; a change to the set then applies to every one of them.",
      inputSchema: { ruleSets: listOf(ruleSetShape, "The rule sets to add, one or many.") },
      annotations: writes,
      resource: "data-types",
    },
    async ({ projectId, ruleSets }) =>
      answerList(await createEach(ruleSets, (entry) => entry.name, (entry) => readId(createRuleSet(creds(), projectId, entry)))),
  );

  projectTool(
    "update_rule_set",
    {
      title: "Update a rule set",
      description: "Changes a rule set for every field that follows it; constraints and suggestFor replace the stored ones.",
      details:
        "Changes a rule set; every field that follows it gets the change. Send only what changes; constraints and suggestFor replace the stored ones. The field type cannot change while fields follow the set.",
      inputSchema: {
        ruleSetId: z.string().describe("A rule set id from list_rule_sets."),
        ...ruleSetShape,
        name: ruleSetShape.name.optional(),
        fieldType: ruleSetShape.fieldType.optional(),
        constraints: ruleSetShape.constraints.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      resource: "data-types",
    },
    async ({ projectId, ruleSetId, ...input }) =>
      guard(async () => {
        const set = await updateRuleSet(creds(), projectId, ruleSetId, input);
        return { id: set.id, name: set.name };
      }),
  );

  projectTool(
    "delete_rule_set",
    {
      title: "Delete a rule set",
      description: "Removes a rule set. No rule is lost: every field that followed it keeps the set's rules as its own.",
      inputSchema: { ruleSetId: z.string().describe("A rule set id from list_rule_sets.") },
      annotations: destroys,
      resource: "data-types",
    },
    async ({ projectId, ruleSetId }) =>
      guard(async () => {
        await deleteRuleSet(creds(), projectId, ruleSetId);
        return { deleted: ruleSetId };
      }),
  );

  // Who uses a database is drawn in workflows, never set here directly. Object storage is an external tool with a plugin.
  for (const [kind, singular, extra] of [
    ["databases", "database", " Each has a kind (relational, collection, keyvalue, vector); tables belong to a relational database (create_table takes its id)."],
  ] as const) {
    const kindField = z.enum(DATABASE_KINDS).optional().describe("What it holds: relational (tables), collection (documents), keyvalue or vector. Defaults to relational.");
    const kindInput = { kind: kindField };
    projectTool(
      `list_${kind}`,
      {
        title: `List ${kind}`,
        description: `The ${kind} of a project (kind relational, collection, keyvalue or vector) with the services connected to them and their access level.`,
        details: `The ${kind} of a project, each with the services the workflows connect to it and their access level (read or readwrite).${extra}`,
        inputSchema: {},
        annotations: readOnly,
        resource: kind,
      },
      async ({ projectId }) => guard(async () => await listResources(creds(), projectId, kind)),
    );

    projectTool(
      `create_${singular}`,
      {
        title: `Create ${kind}`,
        description: `Adds ${kind} (lower-case letters, digits, dashes). No service uses one until a workflow arrow connects it.`,
        details: `Adds ${kind}. Name: lower-case letters, digits and dashes. No service uses one until a workflow arrow from the service, or one of its endpoints or processes, connects it (create_workflow or add_workflow_steps).`,
        inputSchema: { [kind]: listOf({ name: z.string().min(2).max(63), description: z.string().max(500).optional(), ...kindInput }, `The ${kind} to add, one or many.`) },
        annotations: writes,
        resource: kind,
      },
      async ({ projectId, ...input }) =>
        answerList(await createEach(input[kind], (entry) => entry.name, (entry) => readId(createResource(creds(), projectId, kind, entry)))),
    );

    projectTool(
      `delete_${singular}`,
      {
        title: `Delete a ${singular}`,
        description: `Removes a ${singular}. Refused while it still has tables or appears in a workflow.`,
        inputSchema: { id: z.string() },
        annotations: destroys,
        resource: kind,
      },
      async ({ projectId, id }) =>
        guard(async () => {
          const resource = await deleteResource(creds(), projectId, kind, id);
          return { deleted: resource.id, name: resource.name };
        }),
    );

  }

  projectTool(
    "list_endpoints",
    {
      title: "List endpoints",
      description: "The endpoints of one service of a project.",
      inputSchema: { serviceId: z.string() },
      annotations: readOnly,
      resource: "endpoints",
    },
    async ({ projectId, serviceId }) =>
      guard(async () => (await listEndpoints(creds(), projectId, serviceId)).map(slimEndpoint)),
  );

  projectTool(
    "search",
    {
      title: "Find entries by name",
      description: "Substring search over the names of services, endpoints, data types, variables, workflows, events and processes; returns ids and names only.",
      details:
        "Substring search over the names of services, endpoints, data types, variables, workflows, events and processes of one project. Returns ids and names only — the cheap way to look up an id instead of listing everything.",
      inputSchema: { query: z.string().min(1).max(200) },
      annotations: readOnly,
    },
    async ({ projectId, query }) => guard(() => searchProject(creds(), projectId, query)),
  );

  projectTool(
    "list_environment_variables",
    {
      title: "List environment variables",
      description: "Key, kind, service assignment and id of each variable. VALUES ARE NEVER RETURNED.",
      details:
        "Key, kind, service assignment and the id needed to update or delete one. VALUES ARE NEVER RETURNED — `hasProjectDefault` and `servicesWithOwnValue` only say whether a value is set.",
      inputSchema: {},
      annotations: readOnly,
      resource: "variables",
    },
    async ({ projectId }) =>
      guard(async () => {
        const variables = await listEnvironmentVariables(creds(), projectId);
        return variables.map(withoutValues);
      }),
  );

  projectTool(
    "check_references",
    {
      title: "Check what references an entry",
      description:
        "Whether an entry can be deleted, and what holds it if not. The delete tools run this check themselves — use it to answer before promising a deletion.",
      inputSchema: {
        kind: z.enum(["service", "data_type", "endpoint", "enum"]),
        id: z.string(),
        serviceId: z.string().optional().describe('Required when kind is "endpoint".'),
      },
      annotations: readOnly,
    },
    async ({ projectId, kind, id, serviceId }) =>
      guard(() => {
        if (kind === "service") return canDeleteService(creds(), projectId, id);
        if (kind === "data_type") return canDeleteDataType(creds(), projectId, id);
        if (kind === "enum") return canDeleteEnum(creds(), projectId, id);
        if (!serviceId) throw new GenaraApiError(400, 'kind "endpoint" needs serviceId');
        return canDeleteEndpoint(creds(), projectId, serviceId, id);
      }),
  );

  projectTool(
    "create_service",
    {
      title: "Create services",
      description:
        'Adds services to a project. baseUrl must start with "/" (e.g. /api/playback) — an endpoint has no prefix to hang under without it.',
      inputSchema: {
        services: listOf(
          {
            name: z.string().max(100),
            description: z.string().max(500).optional(),
            baseUrl: z.string().max(200).optional(),
          },
          "The services to add, one or many.",
        ),
      },
      annotations: writes,
      resource: "services",
    },
    async ({ projectId, services }) => {
      const outcomes = await createEach(services, (entry) => entry.name, (entry) => readId(createService(creds(), projectId, entry)));
      const ids = outcomes.flatMap((row) => (row.id ? [row.id] : []));
      // The note is advice; a plugin list the caller may not read must not hide what was created.
      const installations = ids.length > 0 ? await listPlugins(creds(), projectId).catch(() => []) : [];
      const note = buildGroupNote(installations, ids);
      return answerList(outcomes, note ? { note } : {});
    },
  );

  projectTool(
    "update_service",
    {
      title: "Update a service",
      description:
        "Changes name, description or baseUrl of one service. Send only the fields that change. Which plugins generate it is set on the project's plugins, not here.",
      inputSchema: {
        serviceId: z.string(),
        name: z.string().max(100).optional(),
        description: z.string().max(500).optional(),
        baseUrl: z.string().max(200).optional(),
      },
      annotations: { ...writes, idempotentHint: true },
      resource: "services",
    },
    async ({ projectId, serviceId, ...input }) =>
      guard(async () => slimService(await updateService(creds(), projectId, serviceId, input))),
  );

  projectTool(
    "delete_service",
    {
      title: "Delete a service",
      description: "Removes a service; refuses while something references it. cascade true also removes its endpoints, processes and workflow steps (cannot be undone).",
      details:
        "Removes a service. Refuses with the referencing entries when something still points at it. With cascade true it removes the service together with its endpoints, processes and variable associations, and takes every step and arrow that draws them out of the workflows; the workflows stay. That cannot be undone, and it needs the right to write workflows as well as services.",
      inputSchema: {
        serviceId: z.string(),
        cascade: z.boolean().optional().describe("Delete the service with everything it owns instead of refusing while something points at it."),
      },
      annotations: destroys,
      resource: "services",
    },
    async ({ projectId, serviceId, cascade }) =>
      cascade
        ? guard(async () => deleteService(creds(), projectId, serviceId, true))
        : deleteChecked(
            "the service",
            () => canDeleteService(creds(), projectId, serviceId),
            () => deleteService(creds(), projectId, serviceId),
          ),
  );

  projectTool(
    "create_data_type",
    {
      title: "Create data types",
      description: "Adds data types in list order (each name a valid identifier). A type a field or base names must exist or come earlier in the list.",
      details:
        "Adds data types to a project, in list order. A name must be a valid identifier (User, UserProfile2). A field whose type is another data type, and a base in baseTypeIds, need that type to exist first: put the leaves before the types that use them, in this list or an earlier call. baseTypeIds, enumId and ruleSetId take ids or names.",
      inputSchema: {
        dataTypes: listOf(
          {
            name: z.string().max(100),
            description: z.string().max(500).optional(),
            baseTypeIds: z
              .array(z.string())
              .max(20)
              .optional()
              .describe("Data types this type is based on, by id or name, highest priority first. It inherits their fields; on a shared field name the earlier base wins and the type's own field wins over both."),
            fields: z.array(dataTypeFieldSchema).optional(),
          },
          "The data types to add, one or many.",
        ),
      },
      annotations: writes,
      resource: "data-types",
    },
    async ({ projectId, dataTypes }) => {
      const named = buildNameIndex(() => listDataTypes(creds(), projectId));
      const enums = buildNameIndex(() => listEnums(creds(), projectId));
      const ruleSets = buildNameIndex(() => listRuleSets(creds(), projectId));
      const outcomes = await createEach(dataTypes, (entry) => entry.name, async ({ baseTypeIds, fields, ...entry }) => {
        const made = await createDataType(creds(), projectId, {
          ...entry,
          ...(baseTypeIds && { baseTypeIds: await named.resolveAll(baseTypeIds) }),
          ...(fields && { fields: await resolveFieldRefs(enums, ruleSets, fields) }),
        });
        named.add(made);
        return { id: made.id };
      });
      return answerList(outcomes);
    },
  );

  projectTool(
    "update_data_type",
    {
      title: "Update a data type",
      description:
        "Changes one data type. WARNING: `fields` REPLACES the whole field list — read the type with list_data_types first and send every field you want to keep. Omit `fields` to leave them untouched.",
      inputSchema: {
        dataTypeId: z.string(),
        name: z.string().max(100).optional(),
        description: z.string().max(500).optional(),
        baseTypeIds: z
          .array(z.string())
          .max(20)
          .optional()
          .describe("Data types this type is based on, by id or name, highest priority first. REPLACES the stored list. It inherits their fields; on a shared field name the earlier base wins and the type's own field wins over both."),
        fields: z.array(dataTypeFieldSchema).optional(),
      },
      // Destructive on purpose: a `fields` array silently drops every field it omits.
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
      resource: "data-types",
    },
    async ({ projectId, dataTypeId, baseTypeIds, fields, ...input }) =>
      guard(async () => {
        const enums = buildNameIndex(() => listEnums(creds(), projectId));
        const ruleSets = buildNameIndex(() => listRuleSets(creds(), projectId));
        const named = buildNameIndex(() => listDataTypes(creds(), projectId));
        return written(
          await updateDataType(creds(), projectId, dataTypeId, {
            ...input,
            ...(baseTypeIds && { baseTypeIds: await named.resolveAll(baseTypeIds) }),
            ...(fields && { fields: await resolveFieldRefs(enums, ruleSets, fields) }),
          }),
        );
      }),
  );

  projectTool(
    "delete_data_type",
    {
      title: "Delete a data type",
      description: "Removes a data type; refuses while fields, endpoints or events reference it (clear an endpoint's responseDataTypes first).",
      details:
        "Removes a data type. Refuses with the referencing fields, endpoints or events when something still points at it. An endpoint's response counts as a reference: clear it with update_endpoint (responseDataTypes: []) first.",
      inputSchema: { dataTypeId: z.string() },
      annotations: destroys,
      resource: "data-types",
    },
    async ({ projectId, dataTypeId }) =>
      deleteChecked(
        "the data type",
        () => canDeleteDataType(creds(), projectId, dataTypeId),
        () => deleteDataType(creds(), projectId, dataTypeId),
      ),
  );

  projectTool(
    "create_endpoint",
    {
      title: "Create endpoints",
      description: "Adds endpoints, each to a service by id or name. path starts with \"/\" and writes parameters as :name (not {id}); body and form types only for POST, PUT, PATCH.",
      details:
        'Adds endpoints, each to one service named by id or name. path starts with "/", is relative to the service baseUrl, and writes every parameter as its own :name segment (/:id/manifest) — curly braces like /{id} are refused. bodyDatatypeId and formDatatypeId are only allowed for POST, PUT and PATCH. Every data type reference takes an id or the name of an existing data type.',
      inputSchema: {
        endpoints: listOf(
          {
            serviceId: z.string().describe("A service id or name."),
            name: z.string().max(100).optional().describe('Left out: "METHOD /path", such as "DELETE /:id".'),
            method: httpMethodSchema.optional().describe("Defaults to GET; send it for every other method."),
            path: endpointPathSchema,
            ...endpointShape,
          },
          "The endpoints to add, one or many.",
        ),
      },
      annotations: writes,
      resource: "endpoints",
    },
    async ({ projectId, endpoints }) => {
      const services = buildNameIndex(() => listServices(creds(), projectId));
      const dataTypes = buildNameIndex(() => listDataTypes(creds(), projectId));
      const named = endpoints.map((entry) => ({ ...entry, name: entry.name ?? `${entry.method ?? "GET"} ${entry.path}` }));
      const outcomes = await createEach(named, (entry) => entry.name, async ({ serviceId, ...entry }) =>
        readId(createEndpoint(creds(), projectId, await services.resolve(serviceId), await resolveEndpointRefs(dataTypes, entry))).catch((error: unknown) => {
          // A left-out method is GET: a second endpoint on a path that has GET clashes without saying why.
          if (entry.method === undefined && error instanceof GenaraApiError && error.status === 409) {
            throw new GenaraApiError(409, `${error.message} — method was left out and taken as GET; send method (such as DELETE or PUT) for another endpoint on the same path`);
          }
          throw error;
        }),
      );
      return answerList(outcomes);
    },
  );

  projectTool(
    "update_endpoint",
    {
      title: "Update an endpoint",
      description:
        "Changes one endpoint. Send only the fields that change. `responseDataTypes` replaces the response list.",
      inputSchema: {
        serviceId: z.string(),
        endpointId: z.string(),
        name: z.string().max(100).optional(),
        method: httpMethodSchema.optional(),
        path: endpointPathSchema.optional(),
        ...endpointShape,
      },
      annotations: { ...writes, idempotentHint: true },
      resource: "endpoints",
    },
    async ({ projectId, serviceId, endpointId, ...input }) =>
      guard(async () => {
        const dataTypes = buildNameIndex(() => listDataTypes(creds(), projectId));
        return slimEndpoint(await updateEndpoint(creds(), projectId, serviceId, endpointId, await resolveEndpointRefs(dataTypes, input)));
      }),
  );

  projectTool(
    "delete_endpoint",
    {
      title: "Delete an endpoint",
      description: "Removes an endpoint; refuses while referenced (clear its responseDataTypes with update_endpoint first).",
      details:
        "Removes an endpoint. Refuses with the referencing entries when something still points at it. Its own response data types count: clear them with update_endpoint (responseDataTypes: []) first.",
      inputSchema: {
        serviceId: z.string(),
        endpointId: z.string(),
      },
      annotations: destroys,
      resource: "endpoints",
    },
    async ({ projectId, serviceId, endpointId }) =>
      deleteChecked(
        "the endpoint",
        () => canDeleteEndpoint(creds(), projectId, serviceId, endpointId),
        () => deleteEndpoint(creds(), projectId, serviceId, endpointId),
      ),
  );

  projectTool(
    "create_environment_variable",
    {
      title: "Create environment variables",
      description: "Adds variables. A plaintext `value` is stored in CLEAR TEXT and shown to every browser: a credential is kind \"secret\" (no value in Genara, the deployment supplies it) or kind \"file\" with fileName.",
      details:
        'Adds variables to a project. Services in serviceIds and overrides may be named by id or name. The key must be a valid identifier (DATABASE_URL). A plaintext `value` is stored IN CLEAR TEXT and is handed to every browser that opens the project — `masked: true` only hides it in the UI, it is not encryption. Anything that is actually a credential is `kind: "secret"`: it has no value in Genara at all, the deployment config supplies it at runtime (for example from OpenBao), so sending a `value` or `overrides` with it is refused. A credential that has to be a FILE (a multi-line private key) is `kind: "file"` with a `fileName`: the deployment mounts it under that name and the variable holds the path; it has no value either. The answer never contains the value.',
      inputSchema: {
        variables: listOf(
          {
            key: z.string().max(128),
            value: z
              .string()
              .max(8192)
              .optional()
              .describe("Omit for a variable without a project default."),
            kind: z
              .enum(["plaintext", "secret", "file"])
              .optional()
              .describe("Defaults to plaintext. A secret or a file carries no value and no overrides."),
            fileName: z
              .string()
              .max(100)
              .optional()
              .describe("A file only: the file name it is mounted as, no path (for example private_key)."),
            masked: z
              .boolean()
              .optional()
              .describe("Plaintext only: hide the value in the UI. Not encryption."),
            appliesToFutureServices: z
              .boolean()
              .optional()
              .describe("Defaults to true: services added later carry this key too."),
            serviceIds: z.array(z.string()).max(200).optional().describe("Services by id or name."),
            overrides: z
              .record(z.string(), z.string().max(8192))
              .optional()
              .describe(
                "Per-service value, keyed by service id or name. A service listed here carries the key.",
              ),
          },
          "The variables to add, one or many.",
        ),
      },
      annotations: writes,
      resource: "variables",
    },
    async ({ projectId, variables }) => {
      const services = buildNameIndex(() => listServices(creds(), projectId));
      const outcomes = await createEach(variables, (entry) => entry.key, async ({ serviceIds, overrides, ...entry }) =>
        readId(
          createEnvironmentVariable(creds(), projectId, {
            ...entry,
            ...(serviceIds && { serviceIds: await services.resolveAll(serviceIds) }),
            ...(overrides && { overrides: Object.fromEntries(await Promise.all(Object.entries(overrides).map(async ([ref, value]) => [await services.resolve(ref), value]))) }),
          }),
        ),
      );
      return answerList(outcomes);
    },
  );

  projectTool(
    "update_environment_variable",
    {
      title: "Update an environment variable",
      description: "Changes one variable; send only what changes. WARNING: serviceIds and overrides REPLACE the stored assignments, and serviceIds alone DROPS every per-service value.",
      details:
        "Changes one variable. Send only the fields that change. Turning a variable into a `secret` deletes its value and every per-service value. WARNING: `serviceIds` and `overrides` REPLACE the stored assignments wholesale, and sending `serviceIds` without `overrides` DROPS every per-service value — this server cannot restore them, because it never reads a value. Ask the person for the values, or leave both fields alone. The answer never contains the value.",
      inputSchema: {
        variableId: z.string(),
        key: z.string().max(128).optional(),
        value: z.string().max(8192).optional(),
        kind: z.enum(["plaintext", "secret", "file"]).optional(),
        fileName: z.string().max(100).optional(),
        masked: z.boolean().optional(),
        appliesToFutureServices: z.boolean().optional(),
        serviceIds: z.array(z.string()).max(200).optional(),
        overrides: z.record(z.string(), z.string().max(8192)).optional(),
      },
      // Destructive on purpose: serviceIds/overrides drop every assignment they omit.
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
      resource: "variables",
    },
    async ({ projectId, variableId, ...input }) =>
      guard(async () =>
        withoutValues(await updateEnvironmentVariable(creds(), projectId, variableId, input)),
      ),
  );

  projectTool(
    "delete_environment_variable",
    {
      title: "Delete an environment variable",
      description: "Removes a variable and its value; no reference check, so delete only what the user named.",
      details:
        "Removes a variable and its value from the project. There is no reference check for variables — a service that expects the key simply stops receiving it, so delete only what the user named.",
      inputSchema: { variableId: z.string() },
      annotations: destroys,
      resource: "variables",
    },
    async ({ projectId, variableId }) =>
      guard(() => deleteEnvironmentVariable(creds(), projectId, variableId)),
  );

  // project-service stores a reference without checking it and renders a dangling one as
  // `missing`, so an invented id would draw a broken node. Refused here instead.
  // A reference may also be the label the palette shows: a name, or "METHOD /path" for an endpoint.
  const resolveSteps = async (projectId: string, steps: NewStep[], readPalette = () => getWorkflowPalette(creds(), projectId)): Promise<NewStep[]> => {
    if (steps.every((step) => step.kind === "actor")) return steps;
    const palette = await readPalette();
    const resolved = steps.map((step) => (step.kind === "actor" ? step : { ...step, refId: pickNamedId(readPaletteEntries(palette, step.kind), step.refId) }));
    const unknown = resolved.filter((step) => step.kind !== "actor" && !readPaletteEntries(palette, step.kind).some((entry) => entry.id === step.refId));
    if (unknown.length > 0) {
      throw new GenaraApiError(
        400,
        `unknown ${unknown.map((step) => `${step.kind} "${(step as { refId: string }).refId}"`).join(", ")} — give an id from list_endpoints or search, or the exact name; nothing was written`,
      );
    }
    return resolved;
  };

  const loadServiceOwners = async (projectId: string, palette?: WorkflowPalette): Promise<ServiceOwners> => {
    const { endpoints, processes } = palette ?? (await getWorkflowPalette(creds(), projectId));
    const buildOwners = (entries: { id: string; serviceId?: string }[]) =>
      new Map(entries.flatMap((entry) => (entry.serviceId ? [[entry.id, entry.serviceId] as const] : [])));
    return { endpoint: buildOwners(endpoints), process: buildOwners(processes) };
  };

  // The note is advice; a list the caller may not read must not hide what was drawn.
  const readReachNote = async (projectId: string, known?: Promise<WorkflowPalette>) => {
    const [workflows, palette] = await Promise.all([listWorkflows(creds(), projectId), known ?? getWorkflowPalette(creds(), projectId)]).catch(() => [undefined, undefined]);
    return workflows && palette ? buildReachNote(workflows, palette) : undefined;
  };

  const applyWorkflowChange = async (
    projectId: string,
    workflowId: string,
    change: WorkflowChange,
    known?: ServiceOwners,
  ) => {
    let owners = known;
    const writeOnce = async () => {
      const { elements, connectors, version } = await loadWorkflowCanvas(creds(), projectId, workflowId);
      owners ??= change.links?.length ? await loadServiceOwners(projectId) : undefined;
      const edit = editWorkflow({ elements, connectors }, change, owners);
      await storeWorkflowCanvas(creds(), projectId, workflowId, edit.graph, version);
      return edit;
    };
    // Someone wrote the canvas between our read and our write: read it again and apply the change once more.
    const edit = await writeOnce().catch((error: unknown) => {
      if (error instanceof GenaraApiError && error.status === 409) return writeOnce();
      throw error;
    });
    return {
      workflowId,
      elementIds: edit.elementIds,
      connectorIds: edit.connectorIds,
      ...(edit.removedElementIds.length > 0 ? { removedElementIds: edit.removedElementIds } : {}),
      ...(edit.removedConnectorIds.length > 0 ? { removedConnectorIds: edit.removedConnectorIds } : {}),
      ...(edit.skippedLinks > 0 ? { skippedLinks: edit.skippedLinks } : {}),
    };
  };

  projectTool(
    "list_workflows",
    {
      title: "List workflows",
      description: "The workflows of a project with the number of steps and arrows in each. get_workflow reads one.",
      inputSchema: {},
      annotations: readOnly,
      resource: "workflows",
    },
    async ({ projectId }) =>
      guard(async () =>
        (await listWorkflows(creds(), projectId)).map((workflow) => ({
          id: workflow.id,
          name: workflow.name,
          ...(workflow.description ? { description: workflow.description } : {}),
          steps: workflow.elements.length,
          arrows: workflow.connectors.length,
        })),
      ),
  );

  projectTool(
    "get_workflow",
    {
      title: "Read a workflow",
      description: "Steps and arrows of a workflow; `missing` marks a step whose endpoint, process or event was deleted.",
      details:
        "Steps (endpoint, process, event or actor, with the label the canvas shows) and the arrows between them. `missing` marks a step whose endpoint/process/event was deleted.",
      inputSchema: { workflowId: z.string() },
      annotations: readOnly,
      resource: "workflows",
    },
    async ({ projectId, workflowId }) =>
      guard(async () => slimWorkflow(await getWorkflow(creds(), projectId, workflowId))),
  );

  projectTool(
    "list_service_dependencies",
    {
      title: "List service dependencies",
      description: "Which service calls which, derived from the workflow arrows.",
      details:
        "Which service calls which, derived from the arrows of every workflow: an arrow between steps of two different services is a call from the origin's service to the destination's.",
      inputSchema: {},
      annotations: readOnly,
      resource: "workflows",
    },
    async ({ projectId }) => guard(() => listServiceDependencies(creds(), projectId)),
  );

  projectTool(
    "create_workflow",
    {
      title: "Create workflows",
      description: "Creates workflows from steps (endpoint, process, event, cron job or service by id or name, or a named actor) and arrows; without links, actors point at every endpoint step.",
      details:
        "Creates workflows and draws their steps and arrows, one workflow per list element. A step references an endpoint, process or event, or is a named actor, or a cron job (its arrows point at the processes it starts, one or many), or a whole service (kind service). A reference is an id or the exact name; an endpoint's name is \"METHOD /path\". `links` connect steps by their index in `steps`. Without `links`, every actor points at every endpoint step (an actor World before the endpoints makes them public); with no actor or no endpoint, the steps are chained in the given order. Arrows to databases, processes or events then need `links` or add_workflow_steps. Every reference is checked first: an unknown one writes nothing for that workflow. Each answer carries the elementIds and connectorIds drawn. An arrow into a whole service reaches all its endpoints. A `note` names the endpoints no arrow reaches (a render gives them no route) and the databases no service reaches.",
      inputSchema: {
        workflows: listOf(
          {
            name: z.string().max(100),
            description: z.string().max(500).optional(),
            steps: z.array(workflowStepSchema).max(100).optional(),
            links: z.array(workflowLinkSchema).max(200).optional(),
          },
          "The workflows to create, one or many.",
        ),
      },
      annotations: writes,
      resource: "workflows",
    },
    async ({ projectId, workflows }) => {
      let palette: Promise<WorkflowPalette> | undefined;
      const readPalette = () => (palette ??= getWorkflowPalette(creds(), projectId));
      const outcomes = await createEach(workflows, (entry) => entry.name, async ({ name, description, steps: rawSteps, links: givenLinks }) => {
        const links = mapLinkNames(givenLinks, rawSteps ?? []);
        const steps = await resolveSteps(projectId, (rawSteps ?? []).map(toStep), readPalette);
        const defaults = buildDefaultLinks(steps);
        // Dry run first: a refused arrow must not leave an empty workflow behind.
        const owners = steps.length > 1 || links?.length ? await loadServiceOwners(projectId, await readPalette()) : undefined;
        if (owners) editWorkflow(emptyWorkflowGraph(), { steps, links: links ?? defaults }, owners);
        const workflow = await createWorkflow(creds(), projectId, { name, description });
        if (steps.length === 0) return { id: workflow.id, elementIds: [], connectorIds: [] };
        const { elementIds, connectorIds, skippedLinks } = await applyWorkflowChange(projectId, workflow.id, { steps, links: links ?? defaults }, owners);
        return { id: workflow.id, elementIds, connectorIds, ...(skippedLinks ? { skippedLinks } : {}) };
      });
      // Only a drawn arrow changes what is reached; an empty workflow skips the reads.
      const note = outcomes.some((row) => Array.isArray(row.connectorIds) && row.connectorIds.length > 0) ? await readReachNote(projectId, readPalette()) : undefined;
      return answerList(outcomes, note ? { note } : {});
    },
  );

  projectTool(
    "add_workflow_steps",
    {
      title: "Add steps and arrows to a workflow",
      description: "Adds steps and/or arrows to a workflow; a link end is an index into this call's steps or the id of an existing element.",
      details:
        "Adds steps below what is already drawn and/or arrows. A link end is an index into this call's `steps` or the id of an existing element (from get_workflow). A duplicate arrow or a self-loop is skipped and counted, not refused. Merged into the stored document, so an open canvas keeps its own edits.",
      inputSchema: {
        workflowId: z.string(),
        steps: z.array(workflowStepSchema).max(100).optional(),
        links: z.array(workflowLinkSchema).max(200).optional(),
      },
      annotations: writes,
      resource: "workflows",
    },
    async ({ projectId, workflowId, steps: rawSteps, links: givenLinks }) =>
      guard(async () => {
        const steps = await resolveSteps(projectId, (rawSteps ?? []).map(toStep));
        const answer = await applyWorkflowChange(projectId, workflowId, { steps, links: mapLinkNames(givenLinks, rawSteps ?? []) });
        const note = await readReachNote(projectId);
        return note ? { ...answer, note } : answer;
      }),
  );

  projectTool(
    "remove_workflow_elements",
    {
      title: "Remove steps or arrows from a workflow",
      description: "Removes steps (with their arrows) and/or single arrows by the ids get_workflow returns; endpoints, processes and events stay.",
      details:
        "Removes steps (with every arrow touching them) and/or single arrows, by the ids get_workflow returns. The referenced endpoints, processes and events themselves stay. Answers with removedElementIds/removedConnectorIds; an id that was not there is left out.",
      inputSchema: {
        workflowId: z.string(),
        elementIds: z.array(z.string()).max(200).optional(),
        connectorIds: z.array(z.string()).max(200).optional(),
      },
      annotations: destroys,
      resource: "workflows",
    },
    async ({ projectId, workflowId, elementIds, connectorIds }) =>
      guard(() =>
        applyWorkflowChange(projectId, workflowId, {
          removeElementIds: elementIds,
          removeConnectorIds: connectorIds,
        }),
      ),
  );

  projectTool(
    "update_workflow",
    {
      title: "Rename a workflow",
      description: "Changes name or description of one workflow. Steps and arrows change through add_workflow_steps and remove_workflow_elements.",
      inputSchema: {
        workflowId: z.string(),
        name: z.string().max(100).optional(),
        description: z.string().max(500).optional(),
      },
      annotations: { ...writes, idempotentHint: true },
      resource: "workflows",
    },
    async ({ projectId, workflowId, ...input }) =>
      guard(async () => {
        const workflow = await updateWorkflow(creds(), projectId, workflowId, input);
        return { id: workflow.id, name: workflow.name };
      }),
  );

  projectTool(
    "delete_workflow",
    {
      title: "Delete a workflow",
      description:
        "Deletes a workflow with its steps and arrows. Nothing references a workflow, and the endpoints it drew stay. Ask the user before calling this.",
      inputSchema: { workflowId: z.string() },
      annotations: destroys,
      resource: "workflows",
    },
    async ({ projectId, workflowId }) => guard(() => deleteWorkflow(creds(), projectId, workflowId)),
  );

  projectTool(
    "layout_workflow",
    {
      title: "Lay out a workflow",
      description: "Re-places the steps in columns by call depth; moves nodes only.",
      details:
        "Re-places every step in columns by call depth (a caller left of what it calls) and stacks steps of the same depth, so a fan-out reads as a fan-out. Moves nodes only; steps and arrows stay.",
      inputSchema: { workflowId: z.string() },
      annotations: { ...writes, idempotentHint: true },
      resource: "workflows",
    },
    async ({ projectId, workflowId }) =>
      guard(async () => {
        const { workflowId: id } = await applyWorkflowChange(projectId, workflowId, { relayout: true });
        return { workflowId: id, laidOut: true };
      }),
  );

  projectTool(
    "list_events",
    {
      title: "List events",
      description:
        "The events of a project, each with its payload data type id (resolve it with list_data_types). Their ids go into workflow steps of kind event.",
      inputSchema: {},
      annotations: readOnly,
      resource: "events",
    },
    async ({ projectId }) =>
      guard(async () =>
        (await listEvents(creds(), projectId)).map(({ id, name, description, payloadDataTypeId }) => ({
          id,
          name,
          description,
          payloadDataTypeId,
        })),
      ),
  );

  projectTool(
    "create_event",
    {
      title: "Create events",
      description: "Adds events (name by subject, e.g. user.deleted; payloadDataTypeId a data type id or name). A workflow draws who emits and who consumes one.",
      details:
        "Adds events: something one service announces and others react to. Name one by its subject, e.g. user.deleted. payloadDataTypeId is a data type id or name. A workflow then draws who emits it (arrow from a step into the event) and who consumes it (arrow from the event into a process).",
      inputSchema: {
        events: listOf(
          {
            name: z.string().min(1).max(100),
            description: z.string().max(500).optional(),
            payloadDataTypeId: z.string(),
          },
          "The events to add, one or many.",
        ),
      },
      annotations: writes,
      resource: "events",
    },
    async ({ projectId, events }) => {
      const dataTypes = buildNameIndex(() => listDataTypes(creds(), projectId));
      const outcomes = await createEach(events, (entry) => entry.name, async ({ payloadDataTypeId, ...entry }) =>
        readId(createEvent(creds(), projectId, { ...entry, payloadDataTypeId: await dataTypes.resolve(payloadDataTypeId) })),
      );
      return answerList(outcomes);
    },
  );

  projectTool(
    "update_event",
    {
      title: "Update an event",
      description: "Changes name, description or payload data type of one event. Send only the fields that change.",
      inputSchema: {
        eventId: z.string(),
        name: z.string().min(1).max(100).optional(),
        description: z.string().max(500).optional(),
        payloadDataTypeId: z.string().optional(),
      },
      annotations: { ...writes, idempotentHint: true },
      resource: "events",
    },
    async ({ projectId, eventId, ...input }) =>
      guard(async () => {
        const updated = await updateEvent(creds(), projectId, eventId, input);
        return { id: updated.id, name: updated.name };
      }),
  );

  projectTool(
    "delete_event",
    {
      title: "Delete an event",
      description: "Removes an event. Refuses with the referencing entries when something still points at it.",
      inputSchema: { eventId: z.string() },
      annotations: destroys,
      resource: "events",
    },
    async ({ projectId, eventId }) =>
      deleteChecked(
        "the event",
        () => canDeleteEvent(creds(), projectId, eventId),
        () => deleteEvent(creds(), projectId, eventId),
      ),
  );

  projectTool(
    "list_processes",
    {
      title: "List processes",
      description: "Processes: internal operations described in text, each on one service (not callable from outside). Without serviceId the whole project.",
      details:
        "Processes: internal operations described in text, e.g. a database write or a file upload. Not callable from outside (that is an endpoint) and not infrastructure such as proxy routing or auth filters. Each runs on exactly one service. Without serviceId every process of the project, each with its serviceId; with serviceId only that service's. Their ids go into workflow steps of kind process.",
      inputSchema: {
        serviceId: z.string().optional().describe("Only this service's processes. Omit for the whole project."),
      },
      annotations: readOnly,
      resource: "processes",
    },
    async ({ projectId, serviceId }) =>
      guard(async () => {
        if (serviceId) return (await listProcesses(creds(), projectId, buildOwner({ serviceId }))).map(({ id, name, description }) => ({ id, name, description }));
        return (await listProjectProcesses(creds(), projectId)).map(({ id, name, description, serviceId: service }) => ({ id, name, description, serviceId: service }));
      }),
  );

  projectTool(
    "list_cron_jobs",
    {
      title: "List cron jobs",
      description: "Cron jobs: a five-field schedule and a time zone. A workflow cron job step with arrows to processes says what it starts.",
      details:
        "Cron jobs: the WHEN. A cron job has a five-field schedule and a time zone and owns no process; a workflow with a cron job step and arrows to processes says what it starts, one or many. Several cron jobs may start the same process.",
      inputSchema: {},
      annotations: readOnly,
      resource: "cron-jobs",
    },
    async ({ projectId }) =>
      guard(async () =>
        (await listCronJobs(creds(), projectId)).map(({ id, name, description, schedule, timezone }) => ({ id, name, schedule, timezone, ...(description ? { description } : {}) })),
      ),
  );

  projectTool(
    "create_process",
    {
      title: "Create processes",
      description: "Adds processes, each to one service by id or name: an internal operation described in text. Anything callable from outside is an endpoint.",
      details:
        "Adds processes, each to one service named by id or name: an internal operation described in text, such as \"store the identity in authdb\". Anything callable from outside is an endpoint; proxy routes and auth filters are not processes. A workflow step of kind process then references it; a cron job step with an arrow to it starts it on a schedule.",
      inputSchema: {
        processes: listOf(
          {
            serviceId: z.string().describe("A service id or name."),
            name: z.string().min(1).max(100),
            description: z.string().max(500),
          },
          "The processes to add, one or many.",
        ),
      },
      annotations: writes,
      resource: "processes",
    },
    async ({ projectId, processes }) => {
      const services = buildNameIndex(() => listServices(creds(), projectId));
      const outcomes = await createEach(processes, (entry) => entry.name, async ({ serviceId, ...entry }) =>
        readId(createProcess(creds(), projectId, buildOwner({ serviceId: await services.resolve(serviceId) }), entry)),
      );
      return answerList(outcomes);
    },
  );

  projectTool(
    "update_process",
    {
      title: "Update a process",
      description: "Changes name or description of one process. Give its serviceId and only the fields that change.",
      inputSchema: {
        serviceId: z.string(),
        processId: z.string(),
        name: z.string().min(1).max(100).optional(),
        description: z.string().max(500).optional(),
      },
      annotations: { ...writes, idempotentHint: true },
      resource: "processes",
    },
    async ({ projectId, serviceId, processId, ...input }) =>
      guard(async () => {
        const updated = await updateProcess(creds(), projectId, buildOwner({ serviceId }), processId, input);
        return { id: updated.id, name: updated.name };
      }),
  );

  projectTool(
    "delete_process",
    {
      title: "Delete a process",
      description:
        "Removes a process; give its serviceId. Refuses with the referencing entries when something still points at it.",
      inputSchema: { serviceId: z.string(), processId: z.string() },
      annotations: destroys,
      resource: "processes",
    },
    async ({ projectId, serviceId, processId }) =>
      deleteChecked(
        "the process",
        () => canDeleteProcess(creds(), projectId, buildOwner({ serviceId }), processId),
        () => deleteProcess(creds(), projectId, buildOwner({ serviceId }), processId),
      ),
  );

  projectTool(
    "create_cron_job",
    {
      title: "Create cron jobs",
      description: "Adds cron jobs: a name, a schedule and a time zone each. Then draw one in a workflow as a cron job step with arrows to the processes it starts.",
      inputSchema: {
        cronJobs: listOf(
          { name: z.string().min(1).max(100), description: z.string().max(500).optional(), schedule: cronScheduleSchema, timezone: z.string().max(64).optional().describe("IANA zone such as Europe/Berlin. Defaults to UTC.") },
          "The cron jobs to add, one or many.",
        ),
      },
      annotations: writes,
      resource: "cron-jobs",
    },
    async ({ projectId, cronJobs }) =>
      answerList(await createEach(cronJobs, (entry) => entry.name, (entry) => readId(createCronJob(creds(), projectId, entry)))),
  );

  projectTool(
    "update_cron_job",
    {
      title: "Update a cron job",
      description: "Changes name, description, schedule or time zone of one cron job. Send only the fields that change.",
      inputSchema: { cronJobId: z.string(), name: z.string().min(1).max(100).optional(), description: z.string().max(500).optional(), schedule: cronScheduleSchema.optional(), timezone: z.string().max(64).optional() },
      annotations: { ...writes, idempotentHint: true },
      resource: "cron-jobs",
    },
    async ({ projectId, cronJobId, ...input }) =>
      guard(async () => {
        const updated = await updateCronJob(creds(), projectId, cronJobId, input);
        return { id: updated.id, name: updated.name };
      }),
  );

  projectTool(
    "delete_cron_job",
    {
      title: "Delete a cron job",
      description: "Removes a cron job. Refuses while a workflow still draws it.",
      inputSchema: { cronJobId: z.string() },
      annotations: destroys,
      resource: "cron-jobs",
    },
    async ({ projectId, cronJobId }) =>
      deleteChecked(
        "the cron job",
        () => canDeleteCronJob(creds(), projectId, cronJobId),
        () => deleteCronJob(creds(), projectId, cronJobId),
      ),
  );

  projectTool(
    "list_plugins",
    {
      title: "List installed plugins",
      description: "The plugins installed in a project: id, enabled, scoped services (empty means every service), config and serviceConfig.",
      details:
        "The plugins installed in a project: id, whether it is enabled, the services it is scoped to (empty means every service), the project-wide config (options and rules the user set; unset ones take the manifest default) and serviceConfig, the per-service overrides keyed by service id. Plugins that were never installed are not listed.",
      inputSchema: {},
      annotations: readOnly,
      resource: "plugins",
    },
    async ({ projectId }) =>
      guard(async () =>
        (await listPlugins(creds(), projectId)).map(({ pluginId, enabled, serviceIds, config, serviceConfig }) => ({
          pluginId,
          enabled,
          serviceIds,
          config: config ?? {},
          serviceConfig: serviceConfig ?? {},
        })),
      ),
  );

  const pluginConfigSchema = z.preprocess(
    wrapPluginOptions,
    z
      .object(
        {
          options: z.record(z.string().min(1), z.union([z.boolean(), z.number(), z.string(), z.array(z.string().min(1)).max(100), serviceGroupsSchema, databaseGroupsSchema])).optional(),
          rules: z.record(z.string().min(1), z.enum(["off", "warn", "error"])).optional(),
        },
        { error: (issue) => (issue.code === "unrecognized_keys" ? `config takes only options and rules; ${PLUGIN_ARGUMENTS.join(", ")} go next to config, not inside it` : undefined) },
      )
      .strict(),
  );

  projectTool(
    "update_plugin",
    {
      title: "Enable, disable, scope or configure a plugin",
      description: "Enables, disables, scopes (serviceIds, jobIds, databaseIds, toolIds) or configures one catalog plugin from list_catalog_plugins: config patches options, version pins a release.",
      details:
        "Switches one catalog plugin (its path, e.g. genara/nestjs-service, as list_catalog_plugins shows it) on or off, scopes it to some services, or sets its configuration. config patches the project-wide options and rules (keys and bounds come from the plugin's manifest, see list_catalog_plugins); an option of kind serviceGroups, or groups with of services, takes [{\"name\": \"app\", \"serviceIds\": [...]}], a group with every service is the whole project as one app; an option of kind groups with of databases takes [{\"name\": \"main\", \"databaseIds\": [...]}], the databases of one group share one file. version pins the installation to one exact release (see list_plugin_versions); a yanked version is rejected. serviceConfig sets per-service overrides keyed by service id: a key replaces that service's override, an empty object clears it, keys not mentioned stay. jobIds chooses the jobs a plugin runs (a plugin that offers a job runtime, see list_catalog_plugins); an empty list clears the choice, and a job nobody chose is run by the default runtime. databaseIds chooses the databases a persistence plugin serves, i.e. their engine (see engines in list_catalog_plugins); an empty list means every database of its kind. toolIds chooses the external tools a plugin for a tool is installed on (see list_external_tools and externalTool in list_catalog_plugins); an empty list clears the choice. Without enabled, a plugin the project has not installed yet is installed switched on and an installed one keeps its state; enabled false installs it switched off. Enabling also enables its hard dependencies and names them in alsoEnabled; disabling is refused while an enabled plugin still depends on it.",
      inputSchema: {
        pluginId: z.string().min(5).max(128),
        enabled: z.boolean().optional(),
        // Exact semver like project-service: three numbers, no range, no prerelease tag.
        version: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/).optional(),
        serviceIds: z.array(z.string()).max(200).optional(),
        cronJobIds: z.array(z.string().min(1)).max(200).optional(),
        databaseIds: z.array(z.string().min(1)).max(200).optional(),
        toolIds: z.array(z.string().min(1)).max(200).optional(),
        config: pluginConfigSchema.optional(),
        serviceConfig: z.record(z.string().min(1), pluginConfigSchema).optional(),
      },
      annotations: { ...writes, idempotentHint: true },
      resource: "plugins",
      // Concise keeps config whole: cut at two levels, stored groups read as an empty {} and were sent again.
      concise: (value) => (isRecord(value) ? { ...(buildConciseValue(value) as object), config: value.config, serviceConfig: value.serviceConfig } : buildConciseValue(value)),
    },
    async ({ projectId, pluginId, ...input }) =>
      guard(async () => {
        const { enabled, serviceIds, cronJobIds, databaseIds, toolIds, config, serviceConfig, alsoEnabled } = await updatePlugin(creds(), projectId, pluginId, input);
        return {
          pluginId,
          enabled,
          serviceIds,
          ...(cronJobIds?.length ? { cronJobIds } : {}),
          ...(databaseIds?.length ? { databaseIds } : {}),
          ...(toolIds?.length ? { toolIds } : {}),
          config: config ?? {},
          serviceConfig: serviceConfig ?? {},
          ...(alsoEnabled?.length ? { alsoEnabled } : {}),
        };
      }),
  );

  projectTool(
    "remove_plugin",
    {
      title: "Remove a plugin from a project",
      description: "Removes one plugin installation (path or pin from list_plugins). An enabled plugin goes too: enabled plugins that build on it are switched off first (alsoDisabled).",
      details: "Removes one plugin installation (path or pin as list_plugins shows it). An enabled plugin is removed too: every enabled plugin that builds on it is switched off first and named in alsoDisabled; those stay installed.",
      inputSchema: { pluginId: z.string().min(5).max(128) },
      annotations: destroys,
      resource: "plugins",
    },
    async ({ projectId, pluginId }) => guard(async () => removePlugin(creds(), projectId, pluginId)),
  );

  // Absent only when a cluster deployment has no route to plugin-service.
  if (!fixed || fixed.pluginService) {
    tool(
      "list_catalog_plugins",
      {
        title: "List the plugin catalog",
        description: "The plugins you can install: a summary without a filter; query or ids give full entries with the options update_plugin can set. Needs the plugin-service:read scope.",
        details:
          "The plugins you can install. Without a filter: a summary (id, name, version, first sentence); filter with query (words that must all appear in id, name or description) or ids to get the full entries, or set view. A full entry: id, name, description, newest version, deprecated (the note, only when the newest version is deprecated) and the options and rules update_plugin can set. options: key, type (boolean, number, enum, paths, text, texts, serviceGroups, groups), default and the bounds min/max, values (enum), maxEntries (paths, texts), maxGroups (serviceGroups, groups), of (groups: services or databases, what it groups) or pattern and maxLength (text, texts: the whole value must match the pattern). rules: id and default severity (off, warn, error). jobRuntimes (only on a plugin that runs jobs): how it runs them, with default: true for the one that also runs every job nobody chose; choose jobs with update_plugin jobIds. engines (only on a plugin that stores databases): id, name, kind (relational, collection, keyvalue, vector) and binding (project: serves every database of its kind; database: choose them with update_plugin databaseIds). externalTool (only on a plugin for an external tool): the tool it is installed on and the endpoints, by key, an arrow may name. Yanked versions never show here, see list_plugin_versions. Needs the plugin-service:read scope on a token.",
        inputSchema: {
          query: z.string().max(200).optional().describe("Words that must all appear in the id, name or description, e.g. \"sqlite\" or \"nestjs validation\"."),
          ids: z.array(z.string().min(5).max(128)).max(50).optional().describe("Exact plugin ids, e.g. [\"genara/nestjs\"]."),
          view: z.enum(["summary", "full"]).optional().describe("summary: id, name, version, first sentence; full: every key. Default: full with a filter, summary without."),
        },
        annotations: readOnly,
      },
      async (filter) => guard(async () => filterCatalog(await listCatalogPlugins(creds()), filter)),
    );

    tool(
      "list_plugin_versions",
      {
        title: "List the versions of a plugin",
        description: "Every published version of a catalog plugin, newest first; yanked: true means new installations are refused. Needs the plugin-service:read scope.",
        details:
          "Every published version of one catalog plugin, newest first, with its release date. yanked: true means new installations are refused; deprecationNote says what to use instead. Both keys are absent when they do not apply. Needs the plugin-service:read scope on a token.",
        inputSchema: { pluginId: z.string().min(5).max(128) },
        annotations: readOnly,
      },
      async ({ pluginId }) => guard(() => listPluginVersions(creds(), pluginId)),
    );
  }

  // Absent only when a cluster deployment has no route to history-service.
  if (!fixed || fixed.history) {
    const entityTypeField = z.enum(HISTORY_ENTITY_TYPES).describe("What kind of thing the id names, e.g. SERVICE, ENDPOINT, DATA_TYPE, TABLE, WORKFLOW.");
    const entityIdField = z.string().min(1).max(100).describe("Id of the entity, as the list tool for its kind shows it. A deleted entity keeps its id and its versions.");

    projectTool(
      "list_history",
      {
        title: "List the change history of a project",
        description: "The project's change feed, newest first (who, what, when, field diff). Filter by entityType (with entityId) or actorId; limit 1-500, default 100. Needs the history-service:read scope.",
        details:
          "The project's change feed, newest first: who changed what and when (action CREATED, UPDATED, DELETED, REVERTED or DUPLICATED), the version the change made and a field-level diff for updates. Filter by entityType (with entityId for one entity) or by actorId; limit is 1-500, default 100. viaToken names the personal access token the change came through; absent for the browser. Needs the history-service:read scope on a token.",
        inputSchema: {
          entityType: entityTypeField.optional(),
          entityId: entityIdField.optional(),
          actorId: z.string().min(1).max(100).optional().describe("Only changes made by this user id."),
          limit: z.number().int().min(1).max(500).optional(),
        },
        annotations: readOnly,
      },
      async ({ projectId, ...filter }) => guard(() => listHistory(creds(), projectId, filter)),
    );

    projectTool(
      "list_versions",
      {
        title: "List the versions of one entity",
        description: "Every stored version of one entity, newest first. Read one with get_version, bring it back with restore_version. Needs the history-service:read scope.",
        details:
          "Every stored version of one entity, newest first: the version number, the action, who made it and when. A REVERTED version names revertedToVersion. Read the content of one with get_version; bring it back with restore_version. Works for a deleted entity too. Needs the history-service:read scope on a token.",
        inputSchema: { entityType: entityTypeField, entityId: entityIdField },
        annotations: readOnly,
      },
      async ({ projectId, entityType, entityId }) => guard(() => listVersions(creds(), projectId, entityType, entityId)),
    );

    projectTool(
      "get_version",
      {
        title: "Read one version of an entity",
        description:
          "The full state the entity had at one version, plus who made it and when. Versions come from list_versions. Needs the history-service:read scope on a token.",
        inputSchema: { entityType: entityTypeField, entityId: entityIdField, version: z.number().int().min(1) },
        annotations: readOnly,
      },
      async ({ projectId, entityType, entityId, version }) =>
        guard(() => getVersion(creds(), projectId, entityType, entityId, version)),
    );

    projectTool(
      "restore_version",
      {
        title: "Restore an entity to an earlier version",
        description: "Writes an earlier version back as the current state, recorded as a new REVERTED version; refused for the newest version and a PROJECT. Needs the history-service:write scope on a token.",
        details:
          "Writes the state of one earlier version back as the entity's current state and records it as a new REVERTED version, so the restore itself can be undone by restoring the version before. Refused for the newest version and for a PROJECT. Needs the history-service:write scope on a token, and write access to the entity's family in the project.",
        inputSchema: { entityType: entityTypeField, entityId: entityIdField, version: z.number().int().min(1) },
        annotations: { ...writes, idempotentHint: false },
      },
      async ({ projectId, entityType, entityId, version }) =>
        guard(() => restoreVersion(creds(), projectId, entityType, entityId, version)),
    );
  }

  // Absent only when a cluster deployment has no route to code-generator-service.
  if (!fixed || fixed.codegen) {
    projectTool(
      "export_project",
      {
        title: "Export a project as ZIP",
        description: "Starts generating the whole project as a ZIP and returns its exportId at once; poll get_export with it. Needs the code-generator-service:write scope on a token.",
        details: "Starts generating the whole project into a ZIP archive and returns its exportId at once; the run takes up to a few minutes. Poll get_export with the id. Needs the code-generator-service:write scope on a token.",
        inputSchema: {},
        annotations: writes,
      },
      async ({ projectId }) => guard(() => startExport(creds(), projectId)),
    );

    projectTool(
      "get_export",
      {
        title: "Read an export",
        description: "Status, phase and error code of one export; a ready export names its file count (the ZIP is downloaded on the export page) and keeps runOutput for an hour.",
        details:
          "Status (queued, running, ready, failed, cancelled), current phase and error code of one export. A ready export also names its file count; the ZIP itself is downloaded on the project's export page, not here. A finished export carries runOutput for an hour: what each plugin logged, and how and why the run crashed if it did. What a plugin warned about comes first as warnings: plugin id and message.",
        inputSchema: { exportId: z.string().min(1).max(100) },
        annotations: readOnly,
      },
      async ({ projectId, exportId }) =>
        guard(async () => {
          const backend = creds();
          const run = await getExport(backend, exportId);
          const fileCount = run.status === "ready" ? await exportFileCount(backend, projectId, exportId) : undefined;
          const warnings = run.runOutput?.state === "available" ? collectPluginWarnings(run.runOutput.logs) : [];
          return {
            ...(warnings.length > 0 ? { warnings } : {}),
            id: run.id,
            status: run.status,
            ...(run.phase ? { phase: run.phase } : {}),
            ...(run.errorCode ? { errorCode: run.errorCode } : {}),
            ...(run.filename ? { filename: run.filename } : {}),
            ...(run.byteSize !== undefined ? { byteSize: run.byteSize } : {}),
            ...(fileCount !== undefined ? { fileCount } : {}),
            ...(run.status === "ready" ? { download: "on the project's export page" } : {}),
            ...(run.runOutput ? { runOutput: run.runOutput } : {}),
          };
        }),
    );
  }

  tool(
    "help",
    {
      title: "Full text of a tool",
      description: "The full description of a tool whose own description is short. Without topic: the tools that have one.",
      inputSchema: { topic: z.string().max(100).optional().describe("A tool name.") },
      annotations: readOnly,
    },
    async ({ topic }) =>
      guard(async () => {
        const topics = [...helpTexts.keys()].sort();
        if (topic === undefined) return { topics };
        const text = helpTexts.get(topic);
        return text === undefined ? { topic, text: null, topics } : { topic, text };
      }),
  );

  return { tool, unboundTool, projectTool };
}
