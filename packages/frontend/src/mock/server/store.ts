import type { ActivityFeedEntry, ProjectResponse } from "@/features/project";
import type { ServiceResponse } from "@/features/service";
import type { EndpointResponse } from "@/features/endpoint";
import type { EnvironmentVariable } from "@/features/environment-variable";
import type { PluginInstallation } from "@/features/plugin";
import type { DataTypeResponse, DataTypeResponseField } from "@core/schemas/data-type";
import type { EventResponse } from "@/features/event";
import type { CronJobResponse, FunctionResponse } from "@/features/function";
import type { ActorResponse, WorkloadResponse } from "@core/schemas/connection";
import type { ElementRefRequest } from "@core/schemas/flow";
import { MOCK_PROJECTS } from "@/mock/data/projects";
import { MOCK_SERVICES } from "@/mock/data/services";
import { MOCK_DATA_TYPES } from "@/mock/data/data-types";
import { MOCK_RULE_SETS, type MockRuleSet } from "@/mock/data/rule-sets";
import { MOCK_ENDPOINTS } from "@/mock/data/endpoints";
import { MOCK_ENVIRONMENT_VARIABLES } from "@/mock/data/environment-variables";
import { MOCK_INSTALLATIONS } from "@/mock/data/plugins";
import { MOCK_PROJECT_ACTIVITY } from "@/mock/data/activity";
import { MOCK_CONNECTIONS, MOCK_FLOWS } from "@/mock/data/flows";

/** A connection as the graph stores it; its id is derived from its two ends. */
export type MockConnection = {
  id: string;
  from: ElementRefRequest;
  to: ElementRefRequest;
  access?: "read" | "readwrite";
  createdAt: string;
  updatedAt: string;
};

/** A flow as stored: nodes and edges, each edge drawing one connection. */
export type MockFlow = {
  id: string;
  name: string;
  description: string;
  nodes: { key: string; ref: ElementRefRequest; position: { x: number; y: number } }[];
  edges: { key: string; connectionId: string; fromNode: string; toNode: string }[];
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type MockState = {
  projects: ProjectResponse[];
  deletedProjects: ProjectResponse[];
  services: Record<string, ServiceResponse[]>;
  dataTypes: Record<string, DataTypeResponse[]>;
  ruleSets: Record<string, MockRuleSet[]>;
  endpoints: Record<string, EndpointResponse[]>;
  events: Record<string, EventResponse[]>;
  // Per project slug.
  functions: Record<string, FunctionResponse[]>;
  cronJobs: Record<string, CronJobResponse[]>;
  connections: Record<string, MockConnection[]>;
  actors: Record<string, ActorResponse[]>;
  workloads: Record<string, WorkloadResponse[]>;
  environmentVariables: Record<string, EnvironmentVariable[]>;
  plugins: Record<string, PluginInstallation[]>;
  activity: Record<string, ActivityFeedEntry[]>;
  flows: Record<string, MockFlow[]>;
  nextId: number;
};

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A stored field; `ruleSetId` rides along until the data type schema names it. */
export type MockField = DataTypeResponseField & { ruleSetId?: string | null };

// The seeds name their fields; the link itself lives on the field, as in project-service.
function seedRuleSets(dataTypes: Record<string, DataTypeResponse[]>): Record<string, MockRuleSet[]> {
  return Object.fromEntries(
    Object.entries(MOCK_RULE_SETS).map(([slug, seeds]) => {
      for (const { id, links } of seeds) {
        for (const link of links) {
          const owner = dataTypes[slug]?.find((dataType) => dataType.id === link.dataTypeId);
          const field = owner?.fields.find((each) => each.name === link.fieldName) as MockField | undefined;
          if (field) field.ruleSetId = id;
        }
      }
      return [slug, seeds.map(({ links: _links, ...set }) => clone(set))];
    }),
  );
}

function createState(): MockState {
  const state: MockState = {
    projects: clone(MOCK_PROJECTS),
    deletedProjects: [],
    services: clone(MOCK_SERVICES),
    dataTypes: clone(MOCK_DATA_TYPES),
    ruleSets: {},
    endpoints: clone(MOCK_ENDPOINTS),
    events: {},
    functions: {},
    cronJobs: {},
    connections: clone(MOCK_CONNECTIONS),
    actors: {},
    workloads: {},
    flows: clone(MOCK_FLOWS),
    environmentVariables: clone(MOCK_ENVIRONMENT_VARIABLES),
    plugins: clone(MOCK_INSTALLATIONS),
    activity: clone(MOCK_PROJECT_ACTIVITY),
    nextId: 1,
  };
  state.ruleSets = seedRuleSets(state.dataTypes);
  return state;
}

const container = globalThis as typeof globalThis & {
  __genaraMockState?: MockState;
};

export const state: MockState = (container.__genaraMockState ??= createState());

state.deletedProjects ??= [];
state.environmentVariables ??= clone(MOCK_ENVIRONMENT_VARIABLES);
state.events ??= {};
state.cronJobs ??= {};
state.functions ??= {};
state.connections ??= clone(MOCK_CONNECTIONS);
state.actors ??= {};
state.workloads ??= {};
state.flows ??= clone(MOCK_FLOWS);
state.ruleSets ??= seedRuleSets(state.dataTypes);

export const nextId = (prefix: string): string =>
  `mock-${prefix}-${state.nextId++}`;

export const now = (): string => new Date().toISOString();

export const findProject = (key: string): ProjectResponse | undefined =>
  state.projects.find((project) => project.slug === key || project.id === key);

export const slugOf = (key: string): string => findProject(key)?.slug ?? key;

export const PREDEFINED_DATA_TYPES = [
  {
    name: "STRING",
    label: "String",
    description: "Text value",
    sortOrder: 0,
  },
  {
    name: "INTEGER",
    label: "Integer",
    description: "Whole number",
    sortOrder: 1,
  },
  {
    name: "DOUBLE",
    label: "Double",
    description: "Floating-point number",
    sortOrder: 2,
  },
  {
    name: "BOOLEAN",
    label: "Boolean",
    description: "Boolean value",
    sortOrder: 3,
  },
  {
    name: "UNKNOWN",
    label: "Unknown",
    description: "Unknown/arbitrary type",
    sortOrder: 4,
  },
];
