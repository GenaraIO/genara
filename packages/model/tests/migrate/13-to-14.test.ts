import { describe, expect, it } from "bun:test";
import { connectionIdOf, isSpec13, migrateSpec, migrateSpec13To14, PluginReferenceSchema, type ElementRef } from "@/index.js";

const connect = (from: ElementRef, to: ElementRef) => ({ [connectionIdOf(from, to)]: { from, to } });

const base = {
  services: { orders: { name: "orders" }, billing: { name: "billing" }, tools: { name: "tools" } },
  endpoints: { place: { serviceId: "orders" }, pay: { serviceId: "billing" }, list: { serviceId: "tools" } },
  functions: { charge: { serviceId: "billing" } },
  events: { placed: { name: "order-placed" }, paid: { name: "invoice-paid" }, lonely: { name: "lonely" } },
  databases: { "orders-db": { name: "orders" }, "billing-db": { name: "billing" }, documents: { name: "documents", kind: "collection" } },
  cronJobs: { nightly: { name: "nightly" } },
  externalTools: { gitlab: { name: "gitlab" } },
  fields: { amount: { name: "amount" } },
  connections: {
    ...connect({ type: "endpoint", id: "place" }, { type: "event", id: "placed" }),
    ...connect({ type: "event", id: "placed" }, { type: "function", id: "charge" }),
    ...connect({ type: "endpoint", id: "list" }, { type: "event", id: "paid" }),
    ...connect({ type: "endpoint", id: "place" }, { type: "database", id: "orders-db" }),
    ...connect({ type: "endpoint", id: "pay" }, { type: "database", id: "billing-db" }),
  },
};

type Entry = Record<string, unknown> & { name: string };
type Migrated = { id: string; appliesTo: { type: string; id: string }[] };
const plugin = ({ name, ...rest }: Entry) => ({ id: `genara/${name}`, version: "1.0.0", enabled: true, configuration: {}, serviceIds: [], ...rest });
const migratePlugins = (...plugins: ReturnType<typeof plugin>[]) => {
  const { spec, log } = migrateSpec13To14({ ...base, plugins });
  return { plugins: spec.plugins as Migrated[], log };
};

/** What each plugin applies to after the step, as `type:id`. */
const migrate = (...entries: Entry[]): Record<string, string[]> =>
  Object.fromEntries(migratePlugins(...entries.map(plugin)).plugins.map(({ id, appliesTo }) => [id.slice("genara/".length), appliesTo.map((element) => `${element.type}:${element.id}`)]));

const ALL = ["service:orders", "service:billing", "service:tools"];

describe("migrateSpec13To14", () => {
  it("keeps the services a plugin names and writes out an empty list as every service", () => {
    expect(migrate({ name: "nestjs" }, { name: "fastapi", serviceIds: ["billing"] })).toEqual({ nestjs: ALL, fastapi: ["service:billing"] });
  });

  it("does not widen a plugin whose services are all gone", () => {
    expect(migrate({ name: "nestjs", serviceIds: ["deleted"] })).toEqual({ nestjs: [] });
  });

  it("gives a companion of genara/nestjs its services, and every service without it", () => {
    expect(migrate({ name: "nestjs", serviceIds: ["orders"] }, { name: "zod" }, { name: "prettier", serviceIds: ["tools"] })).toEqual({
      nestjs: ["service:orders"],
      zod: ["service:orders"],
      prettier: ["service:tools"],
    });
    expect(migrate({ name: "zod" })).toEqual({ zod: ALL });
  });

  it("leaves a plugin of the whole project and genara/commander without a service", () => {
    expect(migrate({ name: "helm" }, { name: "commander" })).toEqual({ helm: [], commander: [] });
  });

  it("writes out the databases a plugin can store", () => {
    expect(migrate({ name: "postgresql" }, { name: "mongodb" }, { name: "sqlite", databaseIds: ["billing-db"] })).toEqual({
      postgresql: ["database:orders-db", "database:billing-db"],
      mongodb: ["database:documents"],
      sqlite: ["database:billing-db"],
    });
  });

  it("leaves a database a service uses through genara/prisma out of the migration plugins", () => {
    expect(migrate({ name: "prisma", serviceIds: ["orders"] }, { name: "goose" })).toEqual({
      prisma: ["service:orders", "database:orders-db", "database:billing-db"],
      goose: ["database:billing-db"],
    });
  });

  it("gives genara/kafka the events of its services and genara/nats the others", () => {
    expect(migrate({ name: "kafka", serviceIds: ["orders"] }, { name: "nats" })).toEqual({ kafka: ["event:placed"], nats: ["event:paid", "event:lonely"] });
    expect(migrate({ name: "nats" })).toEqual({ nats: ["event:placed", "event:paid", "event:lonely"] });
  });

  it("keeps chosen cron jobs, tools and refined fields, without the ones that are gone", () => {
    const refinements = [{ fieldId: "amount", type: "MONEY" }, { fieldId: "gone", type: "MONEY" }];
    expect(migratePlugins(plugin({ name: "gitlab-ce", cronJobIds: ["nightly", "gone"], toolIds: ["gitlab"], refinements })).plugins[0] as unknown).toEqual({
      id: "genara/gitlab-ce",
      version: "1.0.0",
      configuration: {},
      appliesTo: [{ type: "cronJob", id: "nightly" }, { type: "externalTool", id: "gitlab" }, { type: "field", id: "amount", configuration: { type: "MONEY" } }],
    });
  });

  it("moves the settings of a service to its entry and names those that have none", () => {
    const serviceConfiguration = { orders: { options: { health: true } }, billing: { options: { health: false } } };
    const { plugins, log } = migratePlugins(plugin({ name: "nestjs", serviceIds: ["orders"], serviceConfiguration }));
    expect(plugins[0]!.appliesTo as unknown).toEqual([{ type: "service", id: "orders", configuration: { options: { health: true } } }]);
    expect(log).toEqual(["genara/nestjs: dropped the settings of billing, which it does not apply to"]);
  });

  it("leaves out a plugin that was switched off", () => {
    const { plugins, log } = migratePlugins(plugin({ name: "nestjs", enabled: false }), plugin({ name: "helm" }));
    expect(plugins.map(({ id }) => id)).toEqual(["genara/helm"]);
    expect(log).toEqual(["genara/nestjs: left out, it was switched off"]);
  });

  it("knows a plugin by its platform pin", () => {
    const pinned = { ...plugin({ name: "commander" }), id: "0b6f2a3e-4c5d-4e6f-8a7b-0000000000a1/commander" };
    expect(migratePlugins(pinned).plugins[0]!.appliesTo).toEqual([]);
  });

  it("gives entries the schema takes and leaves a spec 14 as it is", () => {
    const { spec } = migrateSpec({ ...base, plugins: [plugin({ name: "nestjs" }), plugin({ name: "kafka" })] });
    for (const entry of spec.plugins as unknown[]) expect(PluginReferenceSchema.safeParse(entry).success).toBe(true);
    expect(isSpec13(spec)).toBe(false);
    expect(migrateSpec(spec)).toEqual({ spec, log: [] });
    expect(migrateSpec(base).spec as unknown).toEqual(base);
  });
});
