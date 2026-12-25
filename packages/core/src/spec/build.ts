// Pure builder: the raw rows of one project in, the specification the render kernel reads out (same rules as code-generator-service).
import { resolveInheritedFields, type Collection, type FieldConstraints, type DatabaseEngine, type DatabaseKind, type DocumentValidation, type EnumDefinition, type ProjectSpecification, type Relation, type Table } from '@genara-io/model';

export interface RawProjectGraph {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
  variables: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    key: string;
    value: string | null;
    kind: 'plaintext' | 'secret' | 'file';
    fileName?: string | null;
    appliesToFutureServices: boolean;
  }[];
  variableServiceAssociations: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    serviceId: string;
    variableId: string;
    overrideValue: string | null;
  }[];
  dataTypes: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    name: string;
    description: string | null;
    declarationStyle: string | null;
    declarationStylePlugin: string | null;
  }[];
  derivations: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    dataTypeId: string;
    baseDataTypeId: string;
    position?: number;
  }[];
  fields: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    name: string;
    parentDataTypeId: string;
    dataTypeId: string;
    description: string | null;
    isRequired: boolean;
    isNullable?: boolean;
    isArray: boolean;
    isPredefinedDataType: boolean;
    constraints?: unknown;
    enumId?: string | null;
    enumValues?: unknown;
    ruleSetId?: string | null;
  }[];
  ruleSets?: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    name: string;
    fieldType: string;
    description: string | null;
    constraints: unknown;
    suggestFor: string[];
  }[];
  services: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    name: string;
    description: string | null;
    baseUrl?: string | null;
  }[];
  endpoints: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    name: string;
    description: string | null;
    method: string;
    path: string;
    serviceId: string;
    queryParamDatatypeId: string | null;
    pathParamDatatypeId: string | null;
    bodyDatatypeId: string | null;
    headerDatatypeId: string | null;
    formDatatypeId: string | null;
    denyAll?: boolean;
  }[];
  events: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    name: string;
    description: string | null;
    payloadDataTypeId: string;
  }[];
  tables?: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    databaseId: string | null;
    name: string;
    description: string | null;
    columns: unknown;
    foreignKeys: unknown;
    indexes?: unknown;
  }[];
  enums?: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    name: string;
    description: string | null;
    kind: string;
    members: unknown;
  }[];
  functions: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    name: string;
    description: string;
    serviceId: string;
    inputDataTypeId: string | null;
    outputDataTypeId: string | null;
  }[];
  cronJobs?: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    name: string;
    description: string | null;
    schedule: string;
    timezone: string;
  }[];
  flows: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    name: string;
    description: string | null;
    nodes: unknown;
    edges: unknown;
  }[];
  connections: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    from: { type: string; id: string; endpointKey: string | null };
    to: { type: string; id: string; endpointKey: string | null };
    access: string | null;
  }[];
  actors: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    name: string;
    description: string | null;
    identityKind: string;
    role: string | null;
  }[];
  workloads: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    name: string;
    description: string | null;
    serviceIds: string[];
  }[];
  collections?: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    databaseId: string;
    name: string;
    description: string | null;
    dataTypeId: string | null;
    timestamps: boolean;
    fields: unknown;
    indexes: unknown;
  }[];
  databases?: RawResource[];
  externalTools?: RawResource[];
  endpointResponseAssociations: {
    id: string;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
    httpStatusCode: number;
    endpointId: string;
    dataTypeId: string | null;
    isPredefinedDataType?: boolean;
    isArray: boolean;
  }[];
  relations?: RawRelation[];
  pluginInstallations?: {
    pluginId: string;
    version: string;
    enabled: boolean;
    config: unknown;
    serviceIds: string[];
    serviceConfig?: unknown;
    refinements?: unknown;
    cronJobIds?: unknown;
    databaseIds?: unknown;
    toolIds?: unknown;
  }[];
}


const readConstraintObject = (raw: unknown): FieldConstraints =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as FieldConstraints) : {};

const buildFieldConstraints = (raw: unknown, setRaw?: unknown): { constraints?: FieldConstraints } => {
  const merged = { ...readConstraintObject(setRaw), ...readConstraintObject(raw) };
  return Object.keys(merged).length > 0 ? { constraints: merged } : {};
};

type RawRuleSet = NonNullable<RawProjectGraph['ruleSets']>[number];

const toSpecRuleSet = (r: RawRuleSet): NonNullable<ProjectSpecification['ruleSets']>[string] => ({
  id: r.id,
  projectId: r.projectId,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  name: r.name,
  fieldType: r.fieldType,
  ...(r.description ? { description: r.description } : {}),
  constraints: readConstraintObject(r.constraints),
  ...(r.suggestFor.length ? { suggestFor: r.suggestFor } : {}),
});

const serviceConfigurationOf = (
  raw: unknown,
): { serviceConfiguration?: Record<string, Record<string, unknown>> } => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries = Object.entries(raw as Record<string, unknown>).filter(
    ([, value]) => value && typeof value === 'object' && !Array.isArray(value),
  );
  return entries.length === 0
    ? {}
    : { serviceConfiguration: Object.fromEntries(entries) as Record<string, Record<string, unknown>> };
};

const refinementsOf = (raw: unknown): { refinements?: { fieldId: string; type: string }[] } =>
  Array.isArray(raw) && raw.length > 0 ? { refinements: raw as { fieldId: string; type: string }[] } : {};

type RawField = RawProjectGraph['fields'][number];
type InheritedCopy = RawField & { inheritedFrom: string };

function buildInheritedFields(project: RawProjectGraph): { copies: InheritedCopy[]; copyIds: Map<string, string[]> } {
  const fieldsByType = new Map<string, RawField[]>();
  for (const field of project.fields) fieldsByType.set(field.parentDataTypeId, [...(fieldsByType.get(field.parentDataTypeId) ?? []), field]);
  const basesByType = new Map<string, string[]>();
  const ordered = [...project.derivations].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  for (const row of ordered) basesByType.set(row.dataTypeId, [...(basesByType.get(row.dataTypeId) ?? []), row.baseDataTypeId]);

  const graph = {
    readFields: (id: string) => (fieldsByType.get(id) ?? []).map((field) => ({ ...field, type: field.dataTypeId })),
    readBases: (id: string) => basesByType.get(id) ?? [],
  };
  const copies: InheritedCopy[] = [];
  const copyIds = new Map<string, string[]>();

  for (const dataTypeId of basesByType.keys()) {
    for (const { field, declaredIn } of resolveInheritedFields(dataTypeId, graph).inherited) {
      const { type: _type, ...source } = field;
      const id = `${source.id}-in-${dataTypeId}`;
      copies.push({ ...source, id, parentDataTypeId: dataTypeId, inheritedFrom: declaredIn });
      copyIds.set(source.id, [...(copyIds.get(source.id) ?? []), id]);
    }
  }
  return { copies, copyIds };
}

const expandRefinements = (raw: unknown, copyIds: Map<string, string[]>): unknown =>
  Array.isArray(raw)
    ? (raw as { fieldId: string; type: string }[]).flatMap((entry) => [
        entry,
        ...(copyIds.get(entry.fieldId) ?? []).map((fieldId) => ({ ...entry, fieldId })),
      ])
    : raw;

const cronJobIdsOf = (raw: unknown): { cronJobIds?: string[] } =>
  Array.isArray(raw) && raw.length > 0 ? { cronJobIds: raw as string[] } : {};

const pickToolIds = (raw: unknown): { toolIds?: string[] } => (Array.isArray(raw) && raw.length > 0 ? { toolIds: raw as string[] } : {});

const pickDatabaseIds = (raw: unknown): { databaseIds?: string[] } =>
  Array.isArray(raw) && raw.length > 0 ? { databaseIds: raw as string[] } : {};

const ENDPOINT_PARAMETER_FIELDS = [
  'queryParamDatatypeId',
  'pathParamDatatypeId',
  'bodyDatatypeId',
  'headerDatatypeId',
  'formDatatypeId',
] as const;

function toRecord<T extends { id: string }, R>(
  items: T[],
  map: (item: T) => R,
): Record<string, R> {
  const record: Record<string, R> = {};
  for (const item of items) {
    record[item.id] = map(item);
  }
  return record;
}

type RawRelationEnd = { dataTypeId: string; fieldName: string; optional: boolean };

type RawRelation = {
  id: string;
  projectId: string;
  createdAt: Date;
  updatedAt: Date;
  serviceId: string;
  description: string | null;
  from: RawRelationEnd;
  to: RawRelationEnd;
  cardinality: string;
  onDelete: string | null;
};

const toRelationEnd = ({ dataTypeId, fieldName, optional }: RawRelationEnd): Relation['from'] => ({ dataTypeId, fieldName, ...(optional ? { optional } : {}) });

const toSpecRelation = (r: RawRelation): Relation => ({
  id: r.id,
  projectId: r.projectId,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  serviceId: r.serviceId,
  ...(r.description ? { description: r.description } : {}),
  from: toRelationEnd(r.from),
  to: toRelationEnd(r.to),
  cardinality: r.cardinality as Relation['cardinality'],
  ...(r.onDelete ? { onDelete: r.onDelete as Relation['onDelete'] } : {}),
});

type RawResource = {
  id: string;
  projectId: string;
  createdAt: Date;
  updatedAt: Date;
  name: string;
  description: string | null;
  engine?: string;
  kind?: string;
  validation?: string | null;
};

function toSpecResource(r: RawResource) {
  return {
    id: r.id,
    projectId: r.projectId,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    name: r.name,
    ...(r.description ? { description: r.description } : {}),
    ...(r.engine && r.engine !== 'postgresql' ? { engine: r.engine as DatabaseEngine } : {}),
    ...(r.kind === 'keyvalue' || r.kind === 'vector' ? { kind: r.kind as DatabaseKind } : {}),
    ...(r.validation ? { validation: r.validation as DocumentValidation } : {}),
  };
}

function toSpecCollection(c: NonNullable<RawProjectGraph['collections']>[number]) {
  return {
    id: c.id,
    projectId: c.projectId,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    databaseId: c.databaseId,
    name: c.name,
    ...(c.description ? { description: c.description } : {}),
    ...(c.dataTypeId ? { dataTypeId: c.dataTypeId } : {}),
    timestamps: c.timestamps,
    fields: c.fields as Collection['fields'],
    indexes: c.indexes as Collection['indexes'],
  };
}

function toSpecEnum(e: NonNullable<RawProjectGraph['enums']>[number]): EnumDefinition {
  return {
    id: e.id,
    projectId: e.projectId,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    name: e.name,
    ...(e.description ? { description: e.description } : {}),
    kind: e.kind as EnumDefinition['kind'],
    members: e.members as EnumDefinition['members'],
  };
}

function toSpecTable(t: NonNullable<RawProjectGraph['tables']>[number] & { databaseId: string }) {
  return {
    id: t.id,
    projectId: t.projectId,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    databaseId: t.databaseId,
    name: t.name,
    ...(t.description ? { description: t.description } : {}),
    columns: t.columns as Table['columns'],
    foreignKeys: t.foreignKeys as Table['foreignKeys'],
    ...(Array.isArray(t.indexes) && t.indexes.length ? { indexes: t.indexes as Table['indexes'] } : {}),
  };
}

function buildPredefinedSpecDataTypes(
  project: RawProjectGraph,
): ProjectSpecification['dataTypes'] {
  const record: ProjectSpecification['dataTypes'] = {};
  const referenced = [
    ...project.fields.filter((field) => field.isPredefinedDataType).map((field) => field.dataTypeId),
    ...project.endpointResponseAssociations.filter((response) => response.isPredefinedDataType === true).flatMap((response) => response.dataTypeId ?? []),
  ];
  for (const name of referenced) {
    if (record[name]) continue;
    record[name] = {
      id: name,
      projectId: project.id,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      name,
      isPredefined: true,
    };
  }
  return record;
}

export function buildProjectSpecification(
  project: RawProjectGraph,
): ProjectSpecification {
  const secretVariableIds = new Set(
    project.variables.filter((v) => v.kind === 'secret' || v.kind === 'file').map((v) => v.id),
  );

  const tables = (project.tables ?? []).filter((t): t is typeof t & { databaseId: string } => t.databaseId !== null);
  const inheritance = buildInheritedFields(project);
  const ruleSetsById = new Map((project.ruleSets ?? []).map((set) => [set.id, set]));

  const spec: ProjectSpecification = {
    id: project.id,
    name: project.name,
    slug: project.slug,
    description: project.description ?? '',
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,

    variables: toRecord(project.variables, (v) => ({
      id: v.id,
      projectId: v.projectId,
      createdAt: v.createdAt,
      updatedAt: v.updatedAt,
      name: v.key,
      description: '',
      value: v.kind === 'secret' || v.kind === 'file' ? '' : (v.value ?? ''),
      kind: v.kind,
      ...(v.kind === 'file' && v.fileName ? { fileName: v.fileName } : {}),
    })),

    variableServiceAssociations: toRecord(
      project.variableServiceAssociations,
      (a) => ({
        id: a.id,
        projectId: a.projectId,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
        serviceId: a.serviceId,
        variableId: a.variableId,
        ...(a.overrideValue === null
          ? {}
          : {
              overrideValue: secretVariableIds.has(a.variableId)
                ? ''
                : a.overrideValue,
            }),
      }),
    ),

    dataTypes: {
      ...toRecord(project.dataTypes, (d) => ({
        id: d.id,
        projectId: d.projectId,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
        name: d.name,
        description: d.description ?? '',
        isPredefined: false,
        declarationStyle: d.declarationStyle ?? undefined,
        declarationStylePlugin: d.declarationStylePlugin ?? undefined,
      })),
      ...buildPredefinedSpecDataTypes(project),
    },

    derivations: toRecord(project.derivations, (d) => ({
      id: d.id,
      projectId: d.projectId,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      dataTypeId: d.dataTypeId,
      baseDataTypeId: d.baseDataTypeId,
      position: d.position ?? 0,
    })),

    fields: toRecord<RawField & { inheritedFrom?: string }, ProjectSpecification['fields'][string]>([...inheritance.copies, ...project.fields], (f) => ({
      id: f.id,
      projectId: f.projectId,
      createdAt: f.createdAt,
      updatedAt: f.updatedAt,
      name: f.name,
      parentDataTypeId: f.parentDataTypeId,
      dataTypeId: f.dataTypeId,
      description: f.description ?? '',
      isRequired: f.isRequired,
      ...(f.isNullable === true ? { isNullable: true } : {}),
      ...(f.enumId ? { enumId: f.enumId } : {}),
      ...(Array.isArray(f.enumValues) && f.enumValues.length > 0 ? { enumValues: f.enumValues as NonNullable<ProjectSpecification['fields'][string]['enumValues']> } : {}),
      isArray: f.isArray,
      ...buildFieldConstraints(f.constraints, f.ruleSetId ? ruleSetsById.get(f.ruleSetId)?.constraints : undefined),
      ...(f.inheritedFrom ? { inheritedFrom: f.inheritedFrom } : {}),
      ...(f.ruleSetId && ruleSetsById.has(f.ruleSetId) ? { ruleSetId: f.ruleSetId } : {}),
    })),

    services: toRecord(project.services, (s) => ({
      id: s.id,
      projectId: s.projectId,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      name: s.name,
      description: s.description ?? '',
      ...(s.baseUrl ? { baseUrl: s.baseUrl } : {}),
    })),

    endpoints: toRecord(project.endpoints, (e) => {
      const endpoint: ProjectSpecification['endpoints'][string] = {
        id: e.id,
        projectId: e.projectId,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
        name: e.name,
        description: e.description ?? '',
        method: e.method as ProjectSpecification['endpoints'][string]['method'],
        path: e.path,
        serviceId: e.serviceId,
      };
      for (const field of ENDPOINT_PARAMETER_FIELDS) {
        if (e[field]) endpoint[field] = e[field];
      }
      if (e.denyAll) endpoint.denyAll = true;
      return endpoint;
    }),

    events: toRecord(project.events, (e) => ({
      id: e.id,
      projectId: e.projectId,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
      name: e.name,
      description: e.description ?? '',
      payloadDataTypeId: e.payloadDataTypeId,
    })),

    ...(tables.length ? { tables: toRecord(tables, toSpecTable) } : {}),
    ...(project.enums?.length ? { enums: toRecord(project.enums, toSpecEnum) } : {}),
    ...(project.collections?.length ? { collections: toRecord(project.collections, toSpecCollection) } : {}),
    ...(project.databases?.length ? { databases: toRecord(project.databases, toSpecResource) } : {}),
    ...(project.externalTools?.length ? { externalTools: toRecord(project.externalTools, toSpecResource) } : {}),
    ...(project.ruleSets?.length ? { ruleSets: toRecord(project.ruleSets, toSpecRuleSet) } : {}),
    ...(project.relations?.length ? { relations: toRecord(project.relations, toSpecRelation) } : {}),

    functions: toRecord(project.functions, (f) => ({
      id: f.id,
      projectId: f.projectId,
      createdAt: f.createdAt,
      updatedAt: f.updatedAt,
      name: f.name,
      description: f.description,
      serviceId: f.serviceId,
      ...(f.inputDataTypeId ? { inputDataTypeId: f.inputDataTypeId } : {}),
      ...(f.outputDataTypeId ? { outputDataTypeId: f.outputDataTypeId } : {}),
    })),

    ...(project.cronJobs?.length
      ? {
          cronJobs: toRecord(project.cronJobs, (j) => ({
            id: j.id,
            projectId: j.projectId,
            createdAt: j.createdAt,
            updatedAt: j.updatedAt,
            name: j.name,
            description: j.description ?? '',
            schedule: j.schedule,
            timezone: j.timezone,
          })),
        }
      : {}),

    flows: toRecord(project.flows, (f) => ({
      id: f.id,
      projectId: f.projectId,
      createdAt: f.createdAt,
      updatedAt: f.updatedAt,
      name: f.name,
      description: f.description ?? '',
      nodes: (f.nodes ?? {}) as ProjectSpecification['flows'][string]['nodes'],
      edges: (f.edges ?? {}) as ProjectSpecification['flows'][string]['edges'],
    })),

    connections: toRecord(project.connections, (c) => ({
      id: c.id,
      projectId: c.projectId,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      from: toRef(c.from),
      to: toRef(c.to),
      ...(c.access === 'read' || c.access === 'readwrite' ? { access: c.access } : {}),
    })),

    actors: toRecord(project.actors, (a) => ({
      id: a.id,
      projectId: a.projectId,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
      name: a.name,
      ...(a.description ? { description: a.description } : {}),
      identity: a.identityKind === 'role' ? { kind: 'role' as const, role: a.role ?? a.name } : { kind: a.identityKind === 'public' ? ('public' as const) : ('authenticated' as const) },
    })),

    ...(project.workloads.length
      ? {
          workloads: toRecord(project.workloads, (w) => ({
            id: w.id,
            projectId: w.projectId,
            createdAt: w.createdAt,
            updatedAt: w.updatedAt,
            name: w.name,
            ...(w.description ? { description: w.description } : {}),
            serviceIds: w.serviceIds,
          })),
        }
      : {}),

    endpointResponseDataTypeAssociations: toRecord(
      project.endpointResponseAssociations,
      (r) => ({
        id: r.id,
        projectId: r.projectId,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        httpStatusCode: r.httpStatusCode,
        endpointId: r.endpointId,
        // No data type: the status answers without a body (spec 12.1.0).
        ...(r.dataTypeId ? { dataTypeId: r.dataTypeId, isArray: r.isArray } : {}),
      }),
    ),

    plugins: (project.pluginInstallations ?? []).map((installation) => ({
      id: installation.pluginId,
      version: installation.version,
      enabled: installation.enabled,
      configuration: (installation.config ?? {}) as Record<string, unknown>,
      serviceIds: installation.serviceIds,
      ...serviceConfigurationOf(installation.serviceConfig),
      ...refinementsOf(expandRefinements(installation.refinements, inheritance.copyIds)),
      ...cronJobIdsOf(installation.cronJobIds),
      ...pickDatabaseIds(installation.databaseIds),
      ...pickToolIds(installation.toolIds),
    })),
  };
  return spec;
}

type Ref = ProjectSpecification['connections'][string]['from'];

// The stored end as the spec takes it: an endpoint key only on a tool's end.
const toRef = (end: { type: string; id: string; endpointKey: string | null }): Ref =>
  ({ type: end.type, id: end.id, ...(end.endpointKey ? { endpointKey: end.endpointKey } : {}) }) as Ref;
