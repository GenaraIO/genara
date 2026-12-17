import { describe, expect, it } from "bun:test";
import { parseManifestV2, type PluginManifestV2 } from "@genara-io/plugin-sdk";
import { MemoryStore } from "@genara-io/engine";
import {
  assertDeterministic,
  runStack,
  stubSpec,
  withDatabase,
  type StackInput,
} from "@genara-io/plugin-testing";
import { MINI_SPEC } from "@genara-io/plugin-testing/mini-spec";
import manifestJson from "../plugin.json";
import module from "../src/apply";
import sqliteManifestJson from "io.genara.sqlite/plugin.json";
import sqliteModule from "io.genara.sqlite/src/apply";

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.manifest;
};

type Spec = typeof MINI_SPEC;

// The option migrations off, for io.genara.prisma and for io.genara.sqlite, which reads it from the spec.
const scriptRef = { id: "genara/prisma", version: "4.18.0", enabled: true, configuration: { options: { migrations: false }, rules: {} }, serviceIds: [] };

const stack = (specData: Spec): StackInput => ({
  plugins: [
    { manifest: load(sqliteManifestJson), module: sqliteModule },
    { manifest: load(manifestJson), module, config: { options: { migrations: false } as never } },
  ],
  services: [],
  spec: stubSpec(),
  specData,
});

const withPlugins = (specData: Spec, extra: unknown[]): Spec =>
  ({
    ...specData,
    plugins: [
      ...((specData as { plugins?: unknown[] }).plugins ?? []),
      ...extra,
    ],
  }) as Spec;
const sqliteRef = (groups: unknown[] = []) => ({
  id: "genara/sqlite",
  version: "0.1.0",
  enabled: true,
  configuration: { options: { groups }, rules: {} },
  serviceIds: [],
});
const nestRef = (groups: unknown[]) => ({
  id: "genara/nestjs",
  version: "0.3.0",
  enabled: true,
  configuration: { options: { groups }, rules: {} },
  serviceIds: [],
});

const withTable = withDatabase(MINI_SPEC, "svc-api", "billing-api");

import postgresqlManifestJson from "io.genara.postgresql/plugin.json";
import postgresqlModule from "io.genara.postgresql/src/apply";

const postgresStack = (specData: Spec): StackInput => ({
  plugins: [
    { manifest: load(postgresqlManifestJson), module: postgresqlModule },
    { manifest: load(manifestJson), module },
  ],
  services: [],
  spec: stubSpec(),
  specData,
});

describe("genara/prisma without genara/nestjs", () => {
  it("writes a plain client module and no provider, module or injection for a Postgres database", async () => {
    const store = new MemoryStore();
    const result = await runStack(store, postgresStack(withTable));
    expect(result.errors).toEqual([]);
    expect(store.read("services/billing-api/prisma/schema.prisma")).toBe(
      store.read("databases/billing-api/prisma/schema.prisma")!,
    );
    expect(store.read("services/billing-api/prisma.config.ts")).not.toBeNull();
    const client = store.read("services/billing-api/src/prisma.ts")!;
    expect(client).toContain("export const prisma = new PrismaClient");
    expect(client).not.toContain("@nestjs");
    expect(store.read("services/billing-api/src/prisma.service.ts")).toBeNull();
    expect(store.read("services/billing-api/src/app.module.ts")).toBeNull();
    const pkg = JSON.parse(store.read("services/billing-api/package.json")!);
    expect(pkg.dependencies["@prisma/client"]).toBeDefined();
    expect(pkg.scripts["prisma:generate"]).toBe("prisma generate");
  });

  it("is deterministic", async () => {
    await assertDeterministic(postgresStack(withTable));
  });

  it("writes a plain client per SQLite file, without a persistence module", async () => {
    const store = new MemoryStore();
    const result = await runStack(
      store,
      stack(withPlugins(withTable, [sqliteRef(), scriptRef])),
    );
    expect(result.errors).toEqual([]);
    expect(
      store.read("services/billing-api/prisma/billing-api/schema.prisma"),
    ).toContain('provider = "sqlite"');
    const client = store.read(
      "services/billing-api/src/billing-api.prisma.ts",
    )!;
    expect(client).toContain(
      "export const billingApiPrisma = new PrismaClient",
    );
    expect(client).toContain(
      "process.env.BILLING_API_DATABASE_URL ?? process.env.DATABASE_URL ?? 'file:./data/billing-api.db'",
    );
    expect(client).toContain(
      "mkdirSync(dirname(url.slice('file:'.length)), { recursive: true })",
    );
    expect(client).not.toContain("@nestjs");
    expect(
      store.read("services/billing-api/src/billing-api.prisma.service.ts"),
    ).toBeNull();
    expect(
      store.read("services/billing-api/src/persistence.module.ts"),
    ).toBeNull();
    const pkg = JSON.parse(store.read("services/billing-api/package.json")!);
    expect(pkg.scripts["db:migrate"]).toBe(
      "sh ../../databases/billing-api/migrate.sh",
    );
    expect(pkg.scripts.prebuild).toBe("bun run prisma:generate");
  });
});
