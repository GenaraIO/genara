import { resolveKind } from "@genara-io/sdk-spec";
import { z, type ZodType } from "zod";
import { flattenFields } from "@/features/collection/model/fields";
import type { ActivityEntityType, EntityVersion, ProjectResponse } from "@/features/project";
import {
  createDataTypeRequestSchema,
  updateDataTypeSchema,
  type DataTypeResponse,
} from "@/schemas/data-type";
import { createEndpointSchema, updateEndpointSchema } from "@/schemas/endpoint";
import { createEventSchema, updateEventSchema } from "@/schemas/event";
import type { EventResponse } from "@/features/event";
import { createCronJobSchema, createProcessSchema, updateCronJobSchema, updateProcessSchema } from "@/schemas/process";
import type { CronJobResponse, ProcessResponse } from "@/features/process";
import { roleNameSchema, type AccessEntry } from "@/schemas/access-control";
import type { SearchResult } from "@/schemas/search";
import {
  createEnvironmentVariableSchema,
  importEnvironmentVariablesSchema,
  updateEnvironmentVariableSchema,
} from "@/schemas/environment-variable";
import type { EnvironmentVariable } from "@/features/environment-variable";
import { createServiceSchema, updateServiceSchema } from "@/schemas/service";
import { MOCK_DATA_TYPE_REFERENCES } from "@/mock/data/data-type-references";
import { MOCK_CATALOG, mockPluginVersions } from "@/mock/data/plugins";
import {
  loadWorkflowState,
  saveWorkflowCanvas,
  storeWorkflowState,
  workflowPalette,
  workflowView,
} from "@/mock/server/workflows";
import { mockVersionsFor } from "@/mock/data/activity";
import { MOCK_COLLECTIONS, MOCK_DATABASES } from "@/mock/data/databases";
import { MOCK_TABLES } from "@/mock/data/tables";
import { createTableRequestSchema, tableBodySchema, type CreateTableRequest, type TableBody, type TableResponse } from "@/schemas/table";
import type { CollectionResponse } from "@/schemas/collection";
import type { ResourceResponse } from "@/schemas/resource";
import type { ExternalToolResponse } from "@/schemas/external-tool";
import { enumBodySchema, type EnumResponse } from "@/schemas/enum";
import {
  PREDEFINED_DATA_TYPES,
  findProject,
  nextId,
  now,
  slugOf,
  state,
  type MockField,
} from "./store";
import { MOCK_ENUMS } from "../data/enums";
import { buildMockFieldId, handleMockRuleSets } from "./rule-sets";

export type MockResponse = {
  status: number;
  body?: unknown;
  redirect?: string;
  // Takes precedence over `body` in the route handler.
  bytes?: Uint8Array;
  contentType?: string;
};

export type MockRequest = {
  method: string;
  segments: string[];
  query: URLSearchParams;
  body: Record<string, unknown>;
  file?: { bytes: Uint8Array; type: string };
};

const ok = (body?: unknown): MockResponse => ({
  status: body === undefined ? 204 : 200,
  body,
});
const created = (body: unknown): MockResponse => ({ status: 201, body });
const notFound = (): MockResponse => ({
  status: 404,
  body: { code: "ERR_NOT_FOUND" },
});
const notHandled = (): MockResponse => ({
  status: 404,
  body: { code: "ERR_MOCK_ROUTE_UNKNOWN" },
});

// Same `details[]` shape as the backend's ZodValidationPipe, so forms behave identically against the mock.
const rejected = (schema: ZodType, body: unknown): MockResponse | null => {
  const result = schema.safeParse(body);
  if (result.success) return null;

  return {
    status: 400,
    body: {
      statusCode: 400,
      code: "ERR_VALIDATION",
      details: result.error.issues
        .filter((issue) => issue.path.length > 0)
        .map((issue) => ({ field: issue.path.join("."), code: issue.message })),
    },
  };
};

const asString = (value: unknown, fallback = ""): string =>
  typeof value === "string" ? value : fallback;

const asRecord = (value: unknown): Record<string, Record<string, unknown>> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, Record<string, unknown>>) : {};

const slugify = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const predefinedNames = new Set(
  PREDEFINED_DATA_TYPES.map((type) => type.name.toLowerCase()),
);

// getDataTypes() maps the backend's raw field shape, not the DataTypeResponse stored here.
function toRawDataType(dataType: DataTypeResponse, all: DataTypeResponse[]) {
  return {
    ...dataType,
    fields: dataType.fields.map((field) => {
      const referenced = all.find(
        (candidate) =>
          candidate.name.toLowerCase() === field.type.toLowerCase(),
      );
      return {
        id: buildMockFieldId(dataType.id, field.name),
        name: field.name,
        description: field.description ?? null,
        isRequired: field.isRequired,
        isArray: field.isArray,
        isPredefinedDataType: !referenced,
        dataTypeId: referenced ? referenced.id : field.type.toUpperCase(),
        dataTypePlugin: field.typePlugin ?? null,
        constraints: field.constraints ?? null,
        ruleSetId: (field as MockField).ruleSetId ?? null,
      };
    }),
  };
}

// Both request shapes, exactly as project-service accepts them.
function declarationFromPayload(body: Record<string, unknown>): {
  declarationStyle?: string;
  declarationStylePlugin?: string;
} {
  const declaration = body.declaration as
    | { kind?: string; style?: string; pluginId?: string }
    | undefined;

  if (declaration?.style) {
    return {
      declarationStyle: declaration.style,
      declarationStylePlugin:
        declaration.kind === "plugin" ? declaration.pluginId : undefined,
    };
  }
  return { declarationStyle: asString(body.declarationStyle) || undefined };
}

// A field's `ruleSetId` absent keeps the stored link (matched by name), null clears it.
function readRuleSetId(field: Record<string, unknown>, previous: MockField | undefined): string | null {
  if (!("ruleSetId" in field)) return previous?.ruleSetId ?? null;
  return typeof field.ruleSetId === "string" ? field.ruleSetId : null;
}

function fieldsFromPayload(
  body: Record<string, unknown>,
  previous: DataTypeResponse["fields"] = [],
): MockField[] {
  const raw = Array.isArray(body.fields)
    ? (body.fields as Record<string, unknown>[])
    : [];
  return raw.map((field) => ({
    name: asString(field.name),
    type: asString(field.type),
    isRequired: Boolean(field.isRequired),
    isArray: Boolean(field.isArray),
    isReference: !predefinedNames.has(asString(field.type).toLowerCase()),
    typePlugin: asString(field.typePlugin) || undefined,
    description: asString(field.description) || undefined,
    ...(field.constraints && typeof field.constraints === "object"
      ? { constraints: field.constraints as MockField["constraints"] }
      : {}),
    ruleSetId: readRuleSetId(field, previous.find((each) => each.name === asString(field.name))),
  }));
}

function versionsFor(
  entityType: ActivityEntityType,
  entity: { id: string; name?: string; createdAt?: string } | undefined,
  projectId: string,
): EntityVersion[] {
  return entity ? mockVersionsFor(entityType, entity, projectId) : [];
}

function handleProjects({ method, query, body }: MockRequest): MockResponse {
  if (method === "GET") {
    const page = Number(query.get("page") ?? 1);
    const limit = Number(query.get("limit") ?? 20);
    return ok({
      data: state.projects.slice((page - 1) * limit, page * limit),
      total: state.projects.length,
      page,
      limit,
    });
  }

  if (method === "POST") {
    const name = asString(body.name, "New Project");
    const project = {
      id: nextId("proj"),
      name,
      slug: asString(body.slug) || slugify(name) || nextId("project"),
      description: asString(body.description) || undefined,
      architecture: asString(body.architecture) || "monolith",
      tags: Array.isArray(body.tags) ? (body.tags as string[]) : [],
      createdAt: now(),
      updatedAt: now(),
    };
    state.projects.push(project);
    state.services[project.slug] = [];
    state.dataTypes[project.slug] = [];
    state.plugins[project.slug] = [];
    state.activity[project.slug] = [];
    return created(project);
  }

  return notHandled();
}

// Like project-service: the first free "-copy" name, the endpoints and the variable links come along.
function duplicateMockService(slug: string, source: (typeof state.services)[string][number]) {
  const services = state.services[slug] ?? [];
  const names = new Set(services.map((service) => service.name));
  let attempt = 1;
  const buildName = () => `${source.name}-copy${attempt === 1 ? "" : `-${attempt}`}`;
  while (names.has(buildName())) attempt++;
  const copy = { ...source, id: nextId("svc"), name: buildName(), baseUrl: null, createdAt: now(), updatedAt: now() };
  services.push(copy);
  state.endpoints[copy.id] = (state.endpoints[source.id] ?? []).map((endpoint) => ({
    ...endpoint,
    id: nextId("ep"),
    serviceId: copy.id,
  }));
  for (const variable of state.environmentVariables[slug] ?? []) {
    if (variable.serviceIds.includes(source.id)) variable.serviceIds.push(copy.id);
  }
  return copy;
}

function handleServices(
  { method, body }: MockRequest,
  slug: string,
  rest: string[],
): MockResponse {
  const project = findProject(slug);
  const services = (state.services[slug] ??= []);
  const [serviceId, nested, endpointId, ...processRest] = rest;

  if (nested === "endpoints")
    return handleEndpoints({ method, body }, slug, serviceId, [endpointId, ...processRest]);

  if (nested === "processes")
    return handleProcesses({ method, body }, slug, { serviceId }, [endpointId, ...processRest]);

  if (serviceId && nested === "can-delete") {
    if (method !== "GET") return notHandled();
    return services.some((service) => service.id === serviceId)
      ? ok({ canDelete: true, references: [] })
      : notFound();
  }

  if (serviceId && nested === "duplicate") {
    if (method !== "POST") return notHandled();
    const source = services.find((service) => service.id === serviceId);
    return source ? created(duplicateMockService(slug, source)) : notFound();
  }

  if (!serviceId) {
    if (method === "GET") return ok(services);
    if (method === "POST") {
      const invalid = rejected(createServiceSchema, body);
      if (invalid) return invalid;

      const service = {
        id: nextId("svc"),
        projectId: project?.id ?? slug,
        name: asString(body.name, "New Service"),
        description: asString(body.description) || undefined,
        baseUrl: asString(body.baseUrl) || null,
        createdAt: now(),
        updatedAt: now(),
      };
      services.push(service);
      state.endpoints[service.id] = [];
      for (const variable of state.environmentVariables[slug] ?? []) {
        if (variable.appliesToFutureServices)
          variable.serviceIds.push(service.id);
      }
      return created(service);
    }
    return notHandled();
  }

  const index = services.findIndex((service) => service.id === serviceId);
  if (index === -1) return notFound();

  if (method === "GET") return ok(services[index]);

  if (method === "PUT" || method === "PATCH") {
    const invalid = rejected(updateServiceSchema, body);
    if (invalid) return invalid;

    services[index] = { ...services[index], ...body, updatedAt: now() };
    return ok(services[index]);
  }

  if (method === "DELETE") {
    services.splice(index, 1);
    delete state.endpoints[serviceId];
    for (const variable of state.environmentVariables[slug] ?? []) {
      variable.serviceIds = variable.serviceIds.filter((id) => id !== serviceId);
      delete variable.overrides[serviceId];
    }
    return ok();
  }

  return notHandled();
}

function handleEndpoints(
  { method, body }: Pick<MockRequest, "method" | "body">,
  slug: string,
  serviceId: string,
  rest: string[],
): MockResponse {
  const endpoints = (state.endpoints[serviceId] ??= []);
  const [endpointId, action] = rest;

  if (endpointId && action === "can-delete") {
    if (method !== "GET") return notHandled();
    return endpoints.some((endpoint) => endpoint.id === endpointId)
      ? ok({ canDelete: true, references: [] })
      : notFound();
  }

  // No CRDT workflow scan in mock mode, so an endpoint is never shown as used in a workflow.
  if (endpointId && action === "lineage") {
    if (method !== "GET") return notHandled();
    return endpoints.some((endpoint) => endpoint.id === endpointId) ? ok([]) : notFound();
  }

  if (!endpointId) {
    if (method === "GET") return ok(endpoints);
    if (method === "POST") {
      const invalid = rejected(createEndpointSchema, body);
      if (invalid) return invalid;

      const endpoint = {
        ...body,
        id: nextId("ep"),
        serviceId,
        name: asString(body.name, "New Endpoint"),
        method: asString(body.method, "GET"),
        path: asString(body.path, "/"),
        createdAt: now(),
        updatedAt: now(),
      } as (typeof endpoints)[number];
      endpoints.push(endpoint);
      return created(endpoint);
    }
    return notHandled();
  }

  const index = endpoints.findIndex((endpoint) => endpoint.id === endpointId);
  if (index === -1) return notFound();

  if (method === "GET") return ok(endpoints[index]);

  if (method === "PUT" || method === "PATCH") {
    const invalid = rejected(updateEndpointSchema, body);
    if (invalid) return invalid;

    endpoints[index] = { ...endpoints[index], ...body, updatedAt: now() };
    return ok(endpoints[index]);
  }

  if (method === "DELETE") {
    endpoints.splice(index, 1);
    return ok();
  }

  return notHandled();
}

// Every process of a project; each runs on one service.
function listProjectProcesses(slug: string): ProcessResponse[] {
  return (state.services[slug] ?? []).flatMap((service) => state.processes[service.id] ?? []);
}

function handleProcesses(
  { method, body }: Pick<MockRequest, "method" | "body">,
  slug: string,
  owner: { serviceId: string },
  rest: string[],
): MockResponse {
  const project = findProject(slug);
  const processes = (state.processes[owner.serviceId] ??= []);
  const [id, action] = rest;

  if (id && action === "can-delete") {
    if (method !== "GET") return notHandled();
    return processes.some((process) => process.id === id)
      ? ok({ canDelete: true, references: [] })
      : notFound();
  }

  if (!id) {
    if (method === "GET") return ok(processes);
    if (method === "POST") {
      const invalid = rejected(createProcessSchema, body);
      if (invalid) return invalid;

      const process: ProcessResponse = {
        id: nextId("proc"),
        projectId: project?.id ?? slug,
        serviceId: owner.serviceId,
        name: asString(body.name, "NewProcess"),
        description: asString(body.description),
        createdAt: now(),
        updatedAt: now(),
      };
      processes.push(process);
      return created(process);
    }
    return notHandled();
  }

  const index = processes.findIndex((process) => process.id === id);
  if (index === -1) return notFound();

  if (method === "GET") return ok(processes[index]);

  if (method === "PATCH") {
    const invalid = rejected(updateProcessSchema, body);
    if (invalid) return invalid;

    processes[index] = { ...processes[index], ...body, updatedAt: now() };
    return ok(processes[index]);
  }

  if (method === "DELETE") {
    processes.splice(index, 1);
    return ok();
  }

  return notHandled();
}

// Jobs as project-service serves them: the when, with a schedule and a time zone.
function handleCronJobs(request: MockRequest, slug: string, rest: string[]): MockResponse {
  const { method, body } = request;
  const cronJobs = (state.cronJobs[slug] ??= []);
  const [id, nested] = rest;
  if (id && nested === "can-delete") return method === "GET" ? ok({ canDelete: true, references: [] }) : notHandled();
  if (!id) {
    if (method === "GET") return ok(cronJobs);
    if (method !== "POST") return notHandled();
    const invalid = rejected(createCronJobSchema, body);
    if (invalid) return invalid;
    const cronJob: CronJobResponse = {
      id: nextId("job"),
      projectId: findProject(slug)?.id ?? slug,
      name: asString(body.name, "new-job"),
      description: asString(body.description) || null,
      schedule: asString(body.schedule, "0 3 * * *"),
      timezone: asString(body.timezone, "UTC"),
      createdAt: now(),
      updatedAt: now(),
    };
    cronJobs.push(cronJob);
    return created(cronJob);
  }

  const index = cronJobs.findIndex((cronJob) => cronJob.id === id);
  if (index === -1) return notFound();
  if (method === "GET") return ok(cronJobs[index]);
  if (method === "PATCH") {
    const invalid = rejected(updateCronJobSchema, body);
    if (invalid) return invalid;
    cronJobs[index] = { ...cronJobs[index]!, ...body, updatedAt: now() };
    return ok(cronJobs[index]);
  }
  if (method === "DELETE") {
    cronJobs.splice(index, 1);
    return ok();
  }
  return notHandled();
}

// Absent means "leave them", as project-service reads a PATCH.
const readBaseTypeIds = (body: Record<string, unknown>): string[] | undefined =>
  Array.isArray(body.baseTypeIds) ? body.baseTypeIds.filter((id): id is string => typeof id === "string") : undefined;

function handleDataTypes(
  { method, body }: MockRequest,
  slug: string,
  rest: string[],
): MockResponse {
  const project = findProject(slug);
  const dataTypes = (state.dataTypes[slug] ??= []);
  const [id, action] = rest;

  if (id === "references") {
    if (method !== "GET") return notHandled();
    return ok(MOCK_DATA_TYPE_REFERENCES[slug] ?? {});
  }

  if (id && action === "can-delete") {
    if (method !== "GET") return notHandled();
    return dataTypes.some((dataType) => dataType.id === id)
      ? ok({ canDelete: true, references: [] })
      : notFound();
  }

  if (!id) {
    if (method === "GET")
      return ok(
        dataTypes.map((dataType) => toRawDataType(dataType, dataTypes)),
      );
    if (method === "POST") {
      const invalid = rejected(createDataTypeRequestSchema, body);
      if (invalid) return invalid;

      const dataType: DataTypeResponse = {
        id: nextId("dt"),
        projectId: project?.id ?? slug,
        name: asString(body.name, "NewType"),
        description: asString(body.description) || undefined,
        ...declarationFromPayload(body),
        baseTypeIds: readBaseTypeIds(body) ?? [],
        fields: fieldsFromPayload(body),
        createdAt: now(),
        updatedAt: now(),
      };
      dataTypes.push(dataType);
      return created(toRawDataType(dataType, dataTypes));
    }
    return notHandled();
  }

  const index = dataTypes.findIndex((dataType) => dataType.id === id);
  if (index === -1) return notFound();

  if (method === "GET") return ok(toRawDataType(dataTypes[index], dataTypes));

  if (method === "PUT" || method === "PATCH") {
    const invalid = rejected(updateDataTypeSchema, body);
    if (invalid) return invalid;

    dataTypes[index] = {
      ...dataTypes[index],
      name: asString(body.name, dataTypes[index].name),
      description: asString(body.description) || dataTypes[index].description,
      ...(body.declaration || body.declarationStyle
        ? declarationFromPayload(body)
        : {
            declarationStyle: dataTypes[index].declarationStyle,
            declarationStylePlugin: dataTypes[index].declarationStylePlugin,
          }),
      baseTypeIds: readBaseTypeIds(body) ?? dataTypes[index].baseTypeIds ?? [],
      fields: body.fields ? fieldsFromPayload(body, dataTypes[index].fields) : dataTypes[index].fields,
      updatedAt: now(),
    };
    return ok(toRawDataType(dataTypes[index], dataTypes));
  }

  if (method === "DELETE") {
    dataTypes.splice(index, 1);
    return ok();
  }

  return notHandled();
}

function handleEvents(
  { method, body }: MockRequest,
  slug: string,
  rest: string[],
): MockResponse {
  const project = findProject(slug);
  const events = (state.events[slug] ??= []);
  const [id, action] = rest;

  if (id && action === "can-delete") {
    if (method !== "GET") return notHandled();
    return events.some((event) => event.id === id)
      ? ok({ canDelete: true, references: [] })
      : notFound();
  }

  if (!id) {
    if (method === "GET") return ok(events);
    if (method === "POST") {
      const invalid = rejected(createEventSchema, body);
      if (invalid) return invalid;

      const event: EventResponse = {
        id: nextId("evt"),
        projectId: project?.id ?? slug,
        name: asString(body.name, "NewEvent"),
        description: asString(body.description) || undefined,
        payloadDataTypeId: asString(body.payloadDataTypeId),
        createdAt: now(),
        updatedAt: now(),
      };
      events.push(event);
      return created(event);
    }
    return notHandled();
  }

  const index = events.findIndex((event) => event.id === id);
  if (index === -1) return notFound();

  if (method === "GET") return ok(events[index]);

  if (method === "PATCH") {
    const invalid = rejected(updateEventSchema, body);
    if (invalid) return invalid;

    events[index] = { ...events[index], ...body, updatedAt: now() };
    return ok(events[index]);
  }

  if (method === "DELETE") {
    events.splice(index, 1);
    return ok();
  }

  return notHandled();
}

// No CRDT workflow scan in mock mode: named actors are those on stored entries plus "World".
// Databases without workflow access: the mock draws no arrows, so every list shows them unused.
const resources: Record<string, ResourceResponse[]> = JSON.parse(JSON.stringify(MOCK_DATABASES)) as Record<string, ResourceResponse[]>;
const collections: Record<string, CollectionResponse[]> = JSON.parse(JSON.stringify(MOCK_COLLECTIONS)) as Record<string, CollectionResponse[]>;

const ENGINE_OF_KIND = { relational: "postgresql", collection: "mongodb" } as const;

// Like the service: kind (or a legacy engine) decides once, the engine is derived, validation is for collections.
function resourceFields(body: Record<string, unknown>, isDatabase: boolean, current?: ResourceResponse): Partial<ResourceResponse> {
  const common = {
    name: body.name === undefined ? current?.name : String(body.name),
    description: body.description === undefined ? (current?.description ?? null) : ((body.description as string | null) ?? null),
  };
  if (!isDatabase) return common;
  const kind = current ? resolveKind(current) : resolveKind(body as Parameters<typeof resolveKind>[0]);
  const engine = kind === "relational" || kind === "collection" ? ENGINE_OF_KIND[kind] : undefined;
  const validation = kind === "collection" ? ((body.validation as ResourceResponse["validation"]) ?? current?.validation ?? "strict") : undefined;
  return { ...common, kind, engine, validation };
}

const isCascade = (query: URLSearchParams) => query.get("cascade") === "true";

// Takes the reference to any of the collections off every field that has it, nested fields too.
function cutCollectionReferences(slug: string, ids: ReadonlySet<string>) {
  for (const collection of collections[slug] ?? []) {
    for (const { field } of flattenFields(collection.fields)) {
      if (field.reference?.kind === "collection" && ids.has(field.reference.targetId)) delete field.reference;
    }
  }
}

function cutTableReferences(slug: string, ids: ReadonlySet<string>) {
  for (const table of tables[slug] ?? []) table.foreignKeys = table.foreignKeys.filter((key) => !ids.has(key.targetTableId));
}

type MockReferenceGroup = { type: string; label: string; items: { id: string; label: string }[] };

// A stand-in for the backend's sha256 plan hash: 64 hex digits that change when the listed references change.
function buildMockPlanHash(references: MockReferenceGroup[]): string {
  const text = references.flatMap((group) => group.items.map((item) => `${group.type}:${item.id}`)).sort().join("\n");
  let hash = 5381;
  for (const character of text) hash = (hash * 33) ^ character.charCodeAt(0);
  return (hash >>> 0).toString(16).padStart(8, "0").repeat(8);
}

// Same shape and filtering as project-service's canDeleteResult: empty groups drop out, kept never blocks.
function canDeleteBody(groups: MockReferenceGroup[], kept: MockReferenceGroup[] = []) {
  const references = groups.filter((group) => group.items.length > 0);
  const keptGroups = kept.filter((group) => group.items.length > 0);
  return { canDelete: references.length === 0, planHash: buildMockPlanHash(references), references, ...(keptGroups.length > 0 ? { kept: keptGroups } : {}) };
}

function handleResources({ method, body, query }: MockRequest, key: string, rest: string[]): MockResponse {
  const list = (resources[key] ??= []);
  const slug = key.split(":")[0]!;
  const isDatabase = key.endsWith(":databases");
  const withCount = (resource: ResourceResponse) =>
    resource.kind === "collection" ? { ...resource, collections: (collections[slug] ?? []).filter((entry) => entry.databaseId === resource.id).length } : resource;
  const [id] = rest;
  if (!id && method === "GET") return ok(list.map(withCount));
  if (!id && method === "POST") {
    const resource = { id: crypto.randomUUID(), access: [], createdAt: now(), updatedAt: now(), ...resourceFields(body, isDatabase) } as ResourceResponse;
    list.push(resource);
    return created(withCount(resource));
  }
  const index = list.findIndex((entry) => entry.id === id);
  if (index < 0) return notFound();
  if (rest[1] === "can-delete" && method === "GET") {
    const inTables = (tables[slug] ?? []).filter((table) => table.databaseId === id).map((table) => ({ id: table.id, label: table.name }));
    const inCollections = (collections[slug] ?? []).filter((entry) => entry.databaseId === id).map((entry) => ({ id: entry.id, label: entry.name }));
    return ok(canDeleteBody([{ type: "table", label: "Tables", items: inTables }, { type: "collection", label: "Collections", items: inCollections }]));
  }
  if (method === "PATCH") {
    list[index] = { ...list[index]!, ...resourceFields(body, isDatabase, list[index]), updatedAt: now() } as ResourceResponse;
    return ok(withCount(list[index]!));
  }
  if (method === "DELETE") {
    const inTables = (tables[slug] ?? []).filter((entry) => entry.databaseId === id);
    const inCollections = (collections[slug] ?? []).filter((entry) => entry.databaseId === id);
    if (inTables.length + inCollections.length > 0 && !isCascade(query)) return { status: 409, body: { code: "ERR_DATABASE_IN_USE" } };
    cutTableReferences(slug, new Set(inTables.map((entry) => entry.id)));
    cutCollectionReferences(slug, new Set(inCollections.map((entry) => entry.id)));
    tables[slug] = (tables[slug] ?? []).filter((entry) => entry.databaseId !== id);
    collections[slug] = (collections[slug] ?? []).filter((entry) => entry.databaseId !== id);
    const [removed] = list.splice(index, 1);
    return ok(removed);
  }
  return notHandled();
}

const externalTools: Record<string, ExternalToolResponse[]> = {};

function handleExternalTools({ method, body }: MockRequest, slug: string, rest: string[]): MockResponse {
  const list = (externalTools[slug] ??= []);
  const [id] = rest;
  if (!id && method === "GET") return ok(list);
  if (!id && method === "POST") {
    const name = String(body.name ?? "");
    if (list.some((entry) => entry.name === name)) return { status: 409, body: { code: "ERR_EXTERNAL_TOOL_NAME_TAKEN" } };
    const tool = { id: crypto.randomUUID(), name, description: (body.description as string | null) ?? null, access: [], createdAt: now(), updatedAt: now() };
    list.push(tool);
    return created(tool);
  }
  const index = list.findIndex((entry) => entry.id === id);
  if (index < 0) return notFound();
  if (rest[1] === "links") return handleToolLinks({ method, body }, list[index]!, rest[2]);
  if (method === "DELETE") return ok(list.splice(index, 1)[0]);
  if (method === "PATCH") {
    const name = body.name === undefined ? list[index]!.name : String(body.name);
    if (list.some((entry, at) => at !== index && entry.name === name)) return { status: 409, body: { code: "ERR_EXTERNAL_TOOL_NAME_TAKEN" } };
    list[index] = { ...list[index]!, ...body, name, updatedAt: now() };
    return ok(list[index]);
  }
  return notHandled();
}

// Mock mode keeps a tool's callers on the tool itself; the real service draws arrows into a workflow instead.
function handleToolLinks({ method, body }: Pick<MockRequest, "method" | "body">, tool: ExternalToolResponse, serviceId: string | undefined): MockResponse {
  const isSame = (entry: ExternalToolResponse["access"][number], ref: string) => entry.actorType === "SERVICE" && entry.actorRef === ref;
  if (method === "POST") {
    const ref = String(body.serviceId ?? "");
    const endpointKey = typeof body.endpointKey === "string" ? body.endpointKey : null;
    if (!tool.access.some((entry) => isSame(entry, ref) && (entry.endpointKey ?? null) === endpointKey)) {
      tool.access.push({ actorType: "SERVICE", actorRef: ref, endpointKey, workflows: [] });
    }
    return created({ workflowId: "mock-workflow" });
  }
  if (method === "DELETE" && serviceId) {
    tool.access = tool.access.filter((entry) => !isSame(entry, serviceId));
    return ok();
  }
  return notHandled();
}

function handleCollections({ method, body, query }: MockRequest, slug: string, rest: string[]): MockResponse {
  const list = (collections[slug] ??= []);
  const [id] = rest;
  if (!id && method === "GET") return ok(list);
  if (!id && method === "POST") {
    const collection = { ...(body as Omit<CollectionResponse, "id" | "createdAt" | "updatedAt">), id: nextId("col"), createdAt: now(), updatedAt: now() };
    list.push(collection);
    return created(collection);
  }
  const index = list.findIndex((entry) => entry.id === id);
  if (index < 0) return notFound();
  if (rest[1] === "can-delete" && method === "GET") {
    const current = list[index]!;
    const database = (resources[`${slug}:databases`] ?? []).find((entry) => entry.id === current.databaseId);
    const referencing = list.filter((entry) => entry.id !== current.id && flattenFields(entry.fields).some(({ field }) => field.reference?.kind === "collection" && field.reference.targetId === current.id));
    return ok(
      canDeleteBody(
        [{ type: "collection", label: "Collections that reference it", items: referencing.map((entry) => ({ id: entry.id, label: entry.name })) }],
        [{ type: "database", label: "Database", items: database ? [{ id: database.id, label: database.name }] : [] }],
      ),
    );
  }
  if (method === "PUT") {
    list[index] = { ...list[index]!, ...(body as Partial<CollectionResponse>), updatedAt: now() };
    return ok(list[index]);
  }
  if (method === "DELETE") {
    const current = list[index]!;
    const referenced = list.some((entry) => entry.id !== current.id && flattenFields(entry.fields).some(({ field }) => field.reference?.kind === "collection" && field.reference.targetId === current.id));
    if (referenced && !isCascade(query)) return { status: 409, body: { code: "ERR_COLLECTION_REFERENCED" } };
    cutCollectionReferences(slug, new Set([current.id]));
    const [removed] = list.splice(index, 1);
    return ok(removed);
  }
  return notHandled();
}

const tables: Record<string, TableResponse[]> = JSON.parse(JSON.stringify(MOCK_TABLES)) as Record<string, TableResponse[]>;

const enums: Record<string, EnumResponse[]> = JSON.parse(JSON.stringify(MOCK_ENUMS)) as Record<string, EnumResponse[]>;

// Mirrors EnumsService: a name is unique per project, and an enum a column, field or collection field still names cannot go.
function handleEnums({ method, body }: MockRequest, slug: string, rest: string[]): MockResponse {
  const list = (enums[slug] ??= []);
  const [id] = rest;
  const nameTaken = (name: string, ownId?: string) => list.some((entry) => entry.name === name && entry.id !== ownId);
  if (!id && method === "GET") return ok(list);
  if (!id && method === "POST") {
    const refused = rejected(enumBodySchema, body);
    if (refused) return refused;
    const input = body as Omit<EnumResponse, "id" | "createdAt" | "updatedAt">;
    if (nameTaken(input.name)) return { status: 409, body: { code: "ERR_ENUM_NAME_TAKEN" } };
    const definition: EnumResponse = { ...input, id: nextId("enum"), createdAt: now(), updatedAt: now() };
    list.push(definition);
    return created(definition);
  }
  const index = list.findIndex((entry) => entry.id === id);
  if (index < 0) return { status: 404, body: { code: "ERR_ENUM_NOT_FOUND" } };
  if (method === "PATCH") {
    const refused = rejected(enumBodySchema, body);
    if (refused) return refused;
    const input = body as Omit<EnumResponse, "id" | "createdAt" | "updatedAt">;
    if (nameTaken(input.name, id)) return { status: 409, body: { code: "ERR_ENUM_NAME_TAKEN" } };
    list[index] = { ...list[index]!, ...input, updatedAt: now() };
    return ok(list[index]);
  }
  if (method === "DELETE") {
    const inTable = (tables[slug] ?? []).some((table) => table.columns.some((column) => column.enumId === id));
    const inDataType = (state.dataTypes[slug] ?? []).some((type) => type.fields.some((field) => field.enumId === id));
    const inCollection = (collections[slug] ?? []).some((collection) => flattenFields(collection.fields).some(({ field }) => field.enumId === id));
    if (inTable || inDataType || inCollection) return { status: 409, body: { code: "ERR_ENUM_IN_USE" } };
    return ok(list.splice(index, 1)[0]);
  }
  return notHandled();
}

// Mirrors TablesService: a name is unique within its database, and a table another one points at cannot go.
function handleTables({ method, body, query }: MockRequest, slug: string, rest: string[]): MockResponse {
  const list = (tables[slug] ??= []);
  const [id, action] = rest;
  const nameTaken = (databaseId: string, name: string, ownId?: string) => list.some((entry) => entry.databaseId === databaseId && entry.name === name && entry.id !== ownId);
  if (!id && method === "GET") return ok(list);
  if (!id && method === "POST") {
    const refused = rejected(createTableRequestSchema, body);
    if (refused) return refused;
    const input = body as CreateTableRequest;
    if (!(resources[`${slug}:databases`] ?? []).some((database) => database.id === input.databaseId)) return { status: 404, body: { code: "ERR_DATABASE_NOT_FOUND" } };
    if (nameTaken(input.databaseId, input.name)) return { status: 409, body: { code: "ERR_TABLE_NAME_TAKEN" } };
    const table: TableResponse = { ...input, description: input.description ?? null, indexes: input.indexes ?? [], id: nextId("tbl"), createdAt: now(), updatedAt: now() };
    list.push(table);
    return created(table);
  }
  const index = list.findIndex((entry) => entry.id === id);
  if (index < 0) return notFound();
  const current = list[index]!;
  if (action === "can-delete" && method === "GET") {
    const database = (resources[`${slug}:databases`] ?? []).find((entry) => entry.id === current.databaseId);
    const referencing = list.filter((entry) => entry.id !== current.id && entry.foreignKeys.some((key) => key.targetTableId === current.id));
    return ok(
      canDeleteBody(
        [{ type: "foreign-key", label: "Tables with a foreign key to it", items: referencing.map((entry) => ({ id: entry.id, label: entry.name })) }],
        [{ type: "database", label: "Database", items: database ? [{ id: database.id, label: database.name }] : [] }],
      ),
    );
  }
  if (method === "GET") return ok(current);
  if (method === "PUT") {
    const refused = rejected(tableBodySchema, body);
    if (refused) return refused;
    const input = body as TableBody;
    if (nameTaken(current.databaseId, input.name, current.id)) return { status: 409, body: { code: "ERR_TABLE_NAME_TAKEN" } };
    list[index] = { ...current, ...input, description: input.description ?? null, indexes: input.indexes ?? current.indexes ?? [], updatedAt: now() };
    return ok(list[index]);
  }
  if (method === "DELETE") {
    if (list.some((entry) => entry.id !== current.id && entry.foreignKeys.some((key) => key.targetTableId === current.id)) && !isCascade(query)) return { status: 409, body: { code: "ERR_TABLE_REFERENCED" } };
    cutTableReferences(slug, new Set([current.id]));
    list.splice(index, 1);
    return ok(current);
  }
  return notHandled();
}

function handleAccessControl(
  { method, body }: MockRequest,
  slug: string,
  rest: string[],
): MockResponse {
  const services = state.services[slug] ?? [];
  const entries = (state.accessEntries[slug] ??= []);
  const [route, id] = rest;

  if (route === "matrix") {
    if (method !== "GET") return notHandled();

    const endpoints = services.flatMap((service) =>
      (state.endpoints[service.id] ?? []).map((endpoint) => ({
        id: endpoint.id,
        name: endpoint.name,
        method: endpoint.method,
        path: endpoint.path,
        serviceId: service.id,
      })),
    );

    const namedActorRefs = new Set(
      entries
        .filter((entry) => entry.actorType === "NAMED_ACTOR")
        .map((entry) => entry.actorRef),
    );
    namedActorRefs.add("World");

    const roleRefs = new Set(entries.filter((entry) => entry.actorType === "ROLE").map((entry) => entry.actorRef));

    const actors = [
      ...services.map((service) => ({
        type: "SERVICE" as const,
        ref: service.id,
        label: service.name,
      })),
      ...[...namedActorRefs].map((ref) => ({
        type: "NAMED_ACTOR" as const,
        ref,
        label: ref,
      })),
      { type: "AUTHENTICATED" as const, ref: "*", label: "Authenticated" },
      ...[...roleRefs].sort().map((ref) => ({ type: "ROLE" as const, ref, label: ref })),
    ];

    return ok({ endpoints, actors, entries });
  }

  if (route === "entries") {
    if (method === "PUT") {
      const endpointId = asString(body.endpointId);
      const actorType = asString(body.actorType) as AccessEntry["actorType"];
      const actorRef = asString(body.actorRef);
      const badRole = actorType === "ROLE" ? rejected(z.object({ actorRef: roleNameSchema }), body) : null;
      if (badRole) return badRole;
      const badToken = actorType === "AUTHENTICATED" ? rejected(z.object({ actorRef: z.literal("*") }), body) : null;
      if (badToken) return badToken;

      const index = entries.findIndex(
        (entry) =>
          entry.endpointId === endpointId &&
          entry.actorType === actorType &&
          entry.actorRef === actorRef,
      );
      const entry: AccessEntry = {
        id: index === -1 ? nextId("ae") : entries[index].id,
        endpointId,
        actorType,
        actorRef,
        allowed: Boolean(body.allowed),
        description: asString(body.description),
      };
      if (index === -1) entries.push(entry);
      else entries[index] = entry;
      return ok(entry);
    }

    if (method === "DELETE" && id) {
      const index = entries.findIndex((entry) => entry.id === id);
      if (index === -1) return notFound();
      entries.splice(index, 1);
      return ok();
    }
  }

  return notHandled();
}

function handleSearch({ query }: MockRequest, slug: string): MockResponse {
  const q = asString(query.get("q")).toLowerCase().trim();
  if (!q) return ok([]);

  const results: SearchResult[] = [];
  for (const service of state.services[slug] ?? []) {
    if (service.name.toLowerCase().includes(q))
      results.push({ type: "service", id: service.id, title: service.name });

    for (const endpoint of state.endpoints[service.id] ?? []) {
      if (
        endpoint.name.toLowerCase().includes(q) ||
        endpoint.path.toLowerCase().includes(q)
      )
        results.push({
          type: "endpoint",
          id: endpoint.id,
          title: endpoint.name,
          subtitle: endpoint.path,
          serviceId: service.id,
        });
    }

    for (const process of state.processes[service.id] ?? []) {
      if (process.name.toLowerCase().includes(q))
        results.push({
          type: "process",
          id: process.id,
          title: process.name,
          serviceId: service.id,
        });
    }
  }

  for (const dataType of state.dataTypes[slug] ?? []) {
    if (dataType.name.toLowerCase().includes(q))
      results.push({ type: "data-type", id: dataType.id, title: dataType.name });
  }

  for (const variable of state.environmentVariables[slug] ?? []) {
    if (variable.key.toLowerCase().includes(q))
      results.push({ type: "variable", id: variable.id, title: variable.key });
  }

  for (const workflow of state.workflows[slug] ?? []) {
    if (workflow.name.toLowerCase().includes(q))
      results.push({ type: "workflow", id: workflow.id, title: workflow.name });
  }

  for (const event of state.events[slug] ?? []) {
    if (event.name.toLowerCase().includes(q))
      results.push({ type: "event", id: event.id, title: event.name });
  }

  return ok(results);
}

// Only restore lives here (feed/versions are in handleHistoryService): it mutates the project-service entity.
function handleHistory(
  { method, body }: MockRequest,
  rest: string[],
): MockResponse {
  const [entityType, entityId, action] = rest as [
    ActivityEntityType,
    string,
    string,
  ];

  if (method === "POST" && action === "restore") {
    return ok({
      entityType,
      entityId,
      restoredFromVersion: Number(body.version ?? 1),
      newVersion: Number(body.version ?? 1) + 1,
      state: null,
    });
  }

  return notHandled();
}

// Mirrors history-service's /feed and /versions, which take projectId/entityType/entityId as query params.
function handleHistoryService({
  method,
  query,
  segments,
}: MockRequest): MockResponse {
  const [route] = segments;
  const slug = slugOf(query.get("projectId") ?? "");

  if (route === "feed") {
    if (method !== "GET") return notHandled();
    return ok(state.activity[slug] ?? []);
  }

  if (route === "versions") {
    if (method !== "GET") return notHandled();
    const entityType = query.get("entityType") as ActivityEntityType;
    const entityId = query.get("entityId") ?? "";
    const source =
      entityType === "SERVICE"
        ? state.services[slug]?.find((service) => service.id === entityId)
        : entityType === "DATA_TYPE"
          ? state.dataTypes[slug]?.find((dataType) => dataType.id === entityId)
          : Object.values(state.endpoints)
              .flat()
              .find((endpoint) => endpoint.id === entityId);

    return ok(versionsFor(entityType, source, findProject(slug)?.id ?? slug));
  }

  return notHandled();
}

function handlePlugins(
  { method, body }: MockRequest,
  slug: string,
  rest: string[],
): MockResponse {
  const installations = (state.plugins[slug] ??= []);
  // The pin is <namespaceId>/<name>: two path segments.
  const pluginId = rest.slice(0, 2).join("/");

  if (rest.length === 0) {
    if (method !== "GET") return notHandled();
    return ok(installations);
  }

  const index = installations.findIndex((entry) => entry.pluginId === pluginId);
  if (index === -1) return notFound();

  if (method === "PUT" || method === "PATCH") {
    const installation = installations[index];
    const patch = (body.config ?? {}) as { options?: object; rules?: object };
    installations[index] = {
      ...installation,
      enabled:
        typeof body.enabled === "boolean" ? body.enabled : installation.enabled,
      serviceIds: Array.isArray(body.serviceIds)
        ? (body.serviceIds as string[])
        : installation.serviceIds,
      cronJobIds: Array.isArray(body.cronJobIds) ? (body.cronJobIds as string[]) : installation.cronJobIds,
      config: {
        options: { ...installation.config.options, ...patch.options },
        rules: { ...installation.config.rules, ...patch.rules },
      },
      updatedAt: now(),
    };
    return ok(installations[index]);
  }

  return notHandled();
}

function handlePlugin({ method, segments }: MockRequest): MockResponse {
  if (method === "GET" && segments.join("/") === "catalog")
    return ok(MOCK_CATALOG);
  const [area, namespaceId, name] = segments;
  if (method === "GET" && area === "artifacts" && namespaceId && name && segments.length === 3) {
    const versions = mockPluginVersions(`${namespaceId}/${name}`);
    return versions ? ok(versions) : notFound();
  }
  return notHandled();
}

const SLUG_KEYED = [
  "services",
  "dataTypes",
  "ruleSets",
  "endpoints",
  "events",
  "processes",
  "cronJobs",
  "accessEntries",
  "environmentVariables",
  "plugins",
  "activity",
  "workflows",
] as const;

const slugTaken = (slug: string, project: ProjectResponse) =>
  state.projects.some((entry) => entry.id !== project.id && entry.slug === slug);

// The mock keys a project's records by slug, so a rename has to move them along.
function updateProject(project: ProjectResponse, body: Record<string, unknown>): MockResponse {
  const slug = asString(body.slug);
  if (slug && slug !== project.slug) {
    if (slugTaken(slug, project))
      return { status: 409, body: { details: [{ field: "slug", code: "ERR_ALREADY_IN_USE" }] } };
    for (const key of SLUG_KEYED) {
      const records = state[key] as Record<string, unknown>;
      if (project.slug in records) {
        records[slug] = records[project.slug];
        delete records[project.slug];
      }
    }
    project.slug = slug;
  }
  if (typeof body.name === "string") project.name = body.name;
  if (typeof body.description === "string") project.description = body.description;
  project.updatedAt = now();
  return ok(project);
}

const DAY_MS = 24 * 60 * 60 * 1000;

// When each project went to the trash; the retention clock starts there.
const trashedAt = new Map<string, string>();

function handleProject(request: MockRequest): MockResponse {
  const [key, area, ...rest] = request.segments;

  if (!key) return handleProjects(request);
  if (key === "predefined-data-types") return ok(PREDEFINED_DATA_TYPES);

  if (key === "by-slug" && request.method === "GET") {
    const [projectSlug] = [area];
    const project = state.projects.find((entry) => entry.slug === projectSlug);
    if (!project) return { status: 404, body: { code: "ERR_PROJECT_NOT_FOUND" } };
    return ok({ projectId: project.id, slug: project.slug });
  }

  if (key === "trash" && request.method === "GET") {
    return ok(
      state.deletedProjects.map((project) => {
        const deletedAt = trashedAt.get(project.id) ?? project.updatedAt;
        return {
          id: project.id,
          name: project.name,
          slug: project.slug,
          description: project.description ?? null,
          architecture: project.architecture,
          deletedAt,
          purgeAt: new Date(Date.parse(deletedAt) + 21 * DAY_MS).toISOString(),
        };
      }),
    );
  }

  const slug = slugOf(key);

  if (!area) {
    const project = findProject(key);
    if (!project) return notFound();
    if (request.method === "GET") return ok(project);
    if (request.method === "PATCH") return updateProject(project, request.body);
    // Soft delete like project-service, so the toast's Undo has something to bring back.
    if (request.method === "DELETE") {
      state.deletedProjects.push(project);
      trashedAt.set(project.id, now());
      state.projects = state.projects.filter(
        (entry) => entry.id !== project.id,
      );
      return ok({ success: true, message: "Project deleted successfully" });
    }
    return notHandled();
  }

  if (area === "purge" && request.method === "DELETE") {
    if (!state.deletedProjects.some((entry) => entry.id === key)) return notFound();
    state.deletedProjects = state.deletedProjects.filter((entry) => entry.id !== key);
    return ok();
  }
  if (area === "restore" && request.method === "POST") {
    const project = state.deletedProjects.find((entry) => entry.id === key);
    if (!project) return notFound();
    state.deletedProjects = state.deletedProjects.filter((entry) => entry !== project);
    state.projects.push(project);
    return ok(project);
  }
  if (area === "slug" && request.method === "PUT") {
    const project = findProject(key);
    if (!project) return notFound();
    const next = asString(request.body.slug);
    if (slugTaken(next, project)) return { status: 409, body: { code: "ERR_OWNERSHIP_SLUG_TAKEN" } };
    return updateProject(project, { slug: next });
  }
  if (area === "slug-availability" && request.method === "GET") {
    const project = findProject(key);
    if (!project) return notFound();
    const candidate = request.query.get("slug") ?? "";
    return ok({ available: candidate !== project.slug && !slugTaken(candidate, project) });
  }
  if (area === "services") return handleServices(request, slug, rest);
  if (area === "data-types") return handleDataTypes(request, slug, rest);
  if (area === "rule-sets") return handleMockRuleSets(request, slug, rest);
  if (area === "events") return handleEvents(request, slug, rest);
  if (area === "processes" && request.method === "GET" && rest.length === 0) return ok(listProjectProcesses(slug));
  if (area === "cron-jobs") return handleCronJobs(request, slug, rest);
  if (area === "variables") return handleVariables(request, slug, rest);
  if (area === "history") return handleHistory(request, rest);
  if (area === "plugins") return handlePlugins(request, slug, rest);
  if (area === "workflows") return handleWorkflows(request, slug, rest);
  if (area === "access-control") return handleAccessControl(request, slug, rest);
  if (area === "databases") return handleResources(request, `${slug}:${area}`, rest);
  if (area === "external-tools") return handleExternalTools(request, slug, rest);
  if (area === "enums") return handleEnums(request, slug, rest);
  if (area === "collections") return handleCollections(request, slug, rest);
  if (area === "tables") return handleTables(request, slug, rest);
  if (area === "search") return handleSearch(request, slug);

  return notHandled();
}

// Mirrors VariablesService: an override implies the key; a PATCH without `overrides` keeps them, narrowed.
function variableTargetState(
  body: Record<string, unknown>,
  current?: EnvironmentVariable,
): Pick<EnvironmentVariable, "serviceIds" | "overrides"> {
  const sentServiceIds = body.serviceIds as string[] | undefined;
  const sentOverrides = body.overrides as Record<string, string> | undefined;

  if (sentServiceIds === undefined && sentOverrides === undefined) {
    return {
      serviceIds: current?.serviceIds ?? [],
      overrides: current?.overrides ?? {},
    };
  }

  const overrides = sentOverrides ?? current?.overrides ?? {};
  const serviceIds = [
    ...new Set([
      ...(sentServiceIds ?? current?.serviceIds ?? []),
      ...Object.keys(sentOverrides ?? {}),
    ]),
  ];

  return {
    serviceIds,
    overrides: Object.fromEntries(
      Object.entries(overrides).filter(([serviceId]) =>
        serviceIds.includes(serviceId),
      ),
    ),
  };
}

function handleWorkflows(
  { method, body }: MockRequest,
  slug: string,
  rest: string[],
): MockResponse {
  const workflows = (state.workflows[slug] ??= []);
  const [id, nested] = rest;

  if (!id) {
    if (method === "GET") return ok(workflows.map(workflowView));
    if (method !== "POST") return notHandled();
    const name = asString(body.name).trim();
    if (!name) return { status: 400, body: { code: "ERR_WORKFLOW_NAME_REQUIRED" } };
    if (workflows.some((entry) => entry.name === name))
      return { status: 409, body: { code: "ERR_WORKFLOW_NAME_EXISTS" } };
    const workflow = {
      id: nextId("wf"),
      name,
      description: asString(body.description),
      elements: [],
      connectors: [],
      createdAt: now(),
      updatedAt: now(),
    };
    workflows.push(workflow);
    return created(workflowView(workflow));
  }

  if (id === "palette" && method === "GET") {
    const services = state.services[slug] ?? [];
    return ok(
      workflowPalette(workflows, {
        services,
        endpoints: services.flatMap((service) => state.endpoints[service.id] ?? []),
        events: state.events[slug] ?? [],
        processes: services.flatMap((service) => state.processes[service.id] ?? []),
        cronJobs: state.cronJobs[slug] ?? [],
      }),
    );
  }

  // No CRDT scan in mock mode, like the "used in workflow" checks above.
  if (id === "service-dependencies" && method === "GET") return ok([]);

  const workflow = workflows.find((entry) => entry.id === id);
  if (!workflow) return notFound();

  if (nested === "state") {
    if (method === "GET") return ok({ state: loadWorkflowState(workflow) });
    if (method === "PUT") {
      const incoming = asString(body.state);
      if (!incoming) return { status: 400, body: { code: "ERR_WORKFLOW_STATE_INVALID" } };
      return ok({ bytes: storeWorkflowState(workflow, incoming) });
    }
    return notHandled();
  }

  if (nested === "canvas" && method === "PUT") {
    saveWorkflowCanvas(workflow, { elements: asRecord(body.elements), connectors: asRecord(body.connectors) });
    return ok({ success: true });
  }

  if (method === "GET") return ok(workflowView(workflow));
  if (method === "PATCH") {
    const name = body.name === undefined ? workflow.name : asString(body.name).trim();
    if (workflows.some((entry) => entry.id !== workflow.id && entry.name === name))
      return { status: 409, body: { code: "ERR_WORKFLOW_NAME_EXISTS" } };
    workflow.name = name;
    if (body.description !== undefined) workflow.description = asString(body.description);
    workflow.updatedAt = now();
    return ok(workflowView(workflow));
  }
  if (method === "DELETE") {
    workflows.splice(workflows.indexOf(workflow), 1);
    return ok({ success: true });
  }
  return notHandled();
}

function handleVariables(
  { method, body }: MockRequest,
  slug: string,
  rest: string[],
): MockResponse {
  const variables = (state.environmentVariables[slug] ??= []);
  const [variableId, action] = rest;

  const keyTaken = (key: string, ownId?: string): MockResponse | null =>
    variables.some((entry) => entry.key === key && entry.id !== ownId)
      ? { status: 409, body: { code: "ERR_ENV_VAR_KEY_EXISTS" } }
      : null;

  const upsertFromImport = (entry: EnvironmentVariable) => {
    const index = variables.findIndex((existing) => existing.key === entry.key);
    if (index === -1) {
      variables.push({ ...entry, id: nextId("env"), createdAt: now(), updatedAt: now() });
      return true;
    }
    variables[index] = { ...variables[index], ...entry, id: variables[index].id, updatedAt: now() };
    return false;
  };

  if (variableId === "import" && method === "POST") {
    const invalid = rejected(importEnvironmentVariablesSchema, body);
    if (invalid) return invalid;

    const entries = body.variables as EnvironmentVariable[];
    const createdCount = entries.filter((entry) =>
      upsertFromImport({
        ...entry,
        ...variableTargetState(
          entry as unknown as Record<string, unknown>,
          variables.find((existing) => existing.key === entry.key),
        ),
      }),
    ).length;

    return ok({
      created: createdCount,
      updated: entries.length - createdCount,
      variables: entries.map((entry) =>
        variables.find((existing) => existing.key === entry.key),
      ),
    });
  }

  if (!variableId) {
    if (method === "GET") return ok(variables);
    if (method === "POST") {
      const invalid = rejected(createEnvironmentVariableSchema, body);
      if (invalid) return invalid;

      const conflict = keyTaken(body.key as string);
      if (conflict) return conflict;

      const kind = (body.kind as EnvironmentVariable["kind"]) ?? "plaintext";
      const variable: EnvironmentVariable = {
        id: nextId("env"),
        key: body.key as string,
        value: kind === "secret" || kind === "file" ? null : ((body.value as string | null) ?? null),
        kind,
        ...(kind === "file" && typeof body.fileName === "string" ? { fileName: body.fileName } : {}),
        masked: kind === "secret" || kind === "file" ? false : ((body.masked as boolean) ?? false),
        appliesToFutureServices: (body.appliesToFutureServices as boolean) ?? true,
        ...variableTargetState(body),
        createdAt: now(),
        updatedAt: now(),
      };
      variables.push(variable);
      return created(variable);
    }
    return notHandled();
  }

  const index = variables.findIndex((entry) => entry.id === variableId);
  if (index === -1) return notFound();

  if (method === "GET") return ok(variables[index]);

  if (method === "PATCH") {
    const invalid = rejected(updateEnvironmentVariableSchema, body);
    if (invalid) return invalid;

    if (typeof body.key === "string") {
      const conflict = keyTaken(body.key, variableId);
      if (conflict) return conflict;
    }

    variables[index] = {
      ...variables[index],
      ...body,
      ...variableTargetState(body, variables[index]),
      id: variableId,
      updatedAt: now(),
    };
    return ok(variables[index]);
  }

  if (method === "DELETE") {
    variables.splice(index, 1);
    return ok();
  }

  return notHandled();
}

export function handleMockRequest(request: MockRequest): MockResponse {
  const [service, ...segments] = request.segments;
  const scoped = { ...request, segments };

  if (service === "history") return handleHistoryService(scoped);
  if (service === "project") return handleProject(scoped);
  if (service === "plugin") return handlePlugin(scoped);

  return notHandled();
}
