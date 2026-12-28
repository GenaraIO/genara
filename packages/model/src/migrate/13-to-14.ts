import { PLUGIN_ELEMENT_TYPES, type PluginElement, type PluginElementType } from "../types/plugin-reference";
import { effectiveAccess } from "../types/access";
import { resolveKind } from "../types/resource";
import type { MigrationResult } from "./12-to-13";

type Configuration = Record<string, unknown>;
export type Spec13Plugin = {
  id: string;
  version: string;
  enabled?: boolean;
  configuration?: Configuration;
  serviceIds?: string[];
  serviceConfiguration?: Record<string, Configuration>;
  databaseIds?: string[];
  refinements?: { fieldId: string; type: string }[];
  cronJobIds?: string[];
  toolIds?: string[];
};
export type Spec13 = Record<string, unknown> & {
  services?: Record<string, unknown>;
  databases?: Record<string, { kind?: string; engine?: string }>;
  events?: Record<string, unknown>;
  endpoints?: Record<string, { serviceId?: string }>;
  functions?: Record<string, { serviceId?: string }>;
  connections?: Record<string, { from: { type: string; id: string }; to: { type: string; id: string } }>;
  plugins?: Spec13Plugin[];
};

/** The last part of an id: genara/nestjs and a platform pin <namespace>/nestjs alike. */
const readName = (id: string): string => id.split("/").pop()!;

/** Plugins that serve the project as a whole: an empty list of services never meant anything to them. */
const PROJECT_PLUGINS = new Set(
  "agent-tasks argocd constitution-md contract-md docker-compose gitlab-ce gitlab-ci-yml helm k3s mongodb nextjs opentofu postgresql renovate repo-readme spec-docs spire sqlite usage".split(" "),
);
/** They took the services of genara/nestjs when they named none themselves. */
const NESTJS_COMPANIONS = new Set("biome eslint mongoose pgvector prettier swagger valibot valkey zod".split(" "));
/** The databases a plugin stores, by its name. */
const DATABASE_KINDS: Record<string, "relational" | "collection"> = {
  alembic: "relational",
  goose: "relational",
  gorm: "relational",
  mongodb: "collection",
  mongoose: "collection",
  postgresql: "relational",
  prisma: "relational",
  sqlalchemy: "relational",
  sqlite: "relational",
};
const MIGRATION_PLUGINS = new Set(["alembic", "goose"]);
const EVENT_PLUGINS = new Set(["kafka", "nats"]);

/** A spec 13 lists services on a plugin or says whether it is switched on; one without plugins reads as 14 already. */
export function isSpec13(input: unknown): input is Spec13 {
  if (typeof input !== "object" || input === null) return false;
  const { plugins } = input as Spec13;
  return Array.isArray(plugins) && plugins.some((entry) => !("appliesTo" in entry));
}

const keep = (chosen: string[] | undefined, known: string[]): string[] => known.filter((id) => chosen?.includes(id));

/**
 * Migrates a specification 13 to 14 (docs/design/applies-to.md, "From 13 to 14"): every plugin names its elements, and an
 * empty list is written out as what it meant to that plugin. Deterministic and idempotent: a spec 14 comes back as it is.
 */
export function migrateSpec13To14(input: unknown): MigrationResult {
  if (!isSpec13(input)) return { spec: input as Record<string, unknown>, log: [] };
  const log: string[] = [];
  const installed = (input.plugins ?? []).filter((entry) => entry.enabled !== false);
  const services = Object.keys(input.services ?? {});
  const databases = Object.keys(input.databases ?? {});
  const find = (name: string): Spec13Plugin | undefined => installed.find((entry) => readName(entry.id) === name);

  const listServices = (entry: Spec13Plugin): string[] => {
    const name = readName(entry.id);
    // A list that lost every entry names nothing that is left: it must not grow into "every service".
    if (entry.serviceIds?.length) return keep(entry.serviceIds, services);
    if (PROJECT_PLUGINS.has(name) || MIGRATION_PLUGINS.has(name) || name === "commander") return [];
    const nestjs = NESTJS_COMPANIONS.has(name) ? find("nestjs") : undefined;
    return nestjs ? listServices(nestjs) : services;
  };

  const access = effectiveAccess(input as unknown as Parameters<typeof effectiveAccess>[0]).resources;
  const listDatabases = (entry: Spec13Plugin): string[] => {
    const name = readName(entry.id);
    if (entry.databaseIds?.length) return keep(entry.databaseIds, databases);
    const kind = DATABASE_KINDS[name];
    if (kind === undefined) return [];
    const stored = databases.filter((id) => resolveKind(input.databases![id] as Parameters<typeof resolveKind>[0]) === kind);
    const prisma = MIGRATION_PLUGINS.has(name) ? find("prisma") : undefined;
    if (!prisma) return stored;
    const prismaServices = listServices(prisma);
    return stored.filter((id) => !access.some((use) => use.resourceId === id && prismaServices.includes(use.serviceId)));
  };

  const findOwner = (end: { type: string; id: string }): string | undefined =>
    end.type === "endpoint" ? input.endpoints?.[end.id]?.serviceId : end.type === "function" ? input.functions?.[end.id]?.serviceId : undefined;
  const listKafkaEvents = (entry: Spec13Plugin): string[] => {
    const served = listServices(entry);
    const reached = new Set(
      Object.values(input.connections ?? {}).flatMap(({ from, to }) => {
        const [event, owner] = to.type === "event" ? [to.id, findOwner(from)] : from.type === "event" ? [from.id, findOwner(to)] : [];
        return event !== undefined && owner !== undefined && served.includes(owner) ? [event] : [];
      }),
    );
    return Object.keys(input.events ?? {}).filter((id) => reached.has(id));
  };
  const listEvents = (entry: Spec13Plugin): string[] => {
    const kafka = find("kafka");
    const taken = kafka ? listKafkaEvents(kafka) : [];
    return readName(entry.id) === "kafka" ? taken : Object.keys(input.events ?? {}).filter((id) => !taken.includes(id));
  };

  const migrate = (entry: Spec13Plugin): Record<string, unknown> => {
    const elements: PluginElement[] = [];
    const add = (type: PluginElementType, ids: string[]): void => void elements.push(...ids.map((id) => ({ type, id })));
    const overrides = entry.serviceConfiguration ?? {};
    if (EVENT_PLUGINS.has(readName(entry.id))) add("event", listEvents(entry));
    else {
      const served = listServices(entry);
      elements.push(...served.map((id) => ({ type: "service" as const, id, ...(overrides[id] && Object.keys(overrides[id]).length > 0 ? { configuration: overrides[id] } : {}) })));
      const lost = Object.keys(overrides).filter((id) => !served.includes(id));
      if (lost.length > 0) log.push(`${entry.id}: dropped the settings of ${lost.sort().join(", ")}, which it does not apply to`);
    }
    add("database", listDatabases(entry));
    add("cronJob", keep(entry.cronJobIds, Object.keys((input.cronJobs ?? {}) as object)));
    add("externalTool", keep(entry.toolIds, Object.keys((input.externalTools ?? {}) as object)));
    const fields = (input.fields ?? {}) as Record<string, unknown>;
    elements.push(...(entry.refinements ?? []).filter(({ fieldId }) => fieldId in fields).map(({ fieldId, type }) => ({ type: "field" as const, id: fieldId, configuration: { type } })));
    elements.sort((left, right) => PLUGIN_ELEMENT_TYPES.indexOf(left.type) - PLUGIN_ELEMENT_TYPES.indexOf(right.type));
    return { id: entry.id, version: entry.version, configuration: entry.configuration ?? {}, appliesTo: elements };
  };

  for (const entry of input.plugins ?? []) if (entry.enabled === false) log.push(`${entry.id}: left out, it was switched off`);
  return { spec: { ...input, plugins: installed.map((entry) => ("appliesTo" in entry ? (entry as Record<string, unknown>) : migrate(entry))) }, log };
}
