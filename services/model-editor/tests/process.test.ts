import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

describe("the commands as a process against the local database", () => {
  const ENTRY = path.resolve(import.meta.dir, "../../extension-manager/src/main.ts");
  const ROOT = path.resolve(import.meta.dir, "../../..");
  let home = "";

  beforeAll(() => {
    home = mkdtempSync(path.join(tmpdir(), "genara-resources-db-"));
  });

  afterAll(() => rmSync(home, { recursive: true, force: true }));

  // The core dispatches to edit-local, which reaches the database through `genara studio api` of this checkout.
  async function run(
    args: string[],
  ): Promise<{ code: number; out: string; err: string }> {
    // The checkout is a project folder on the platform: --backend local edits the database of the test.
    const child = Bun.spawn(["bun", ENTRY, "model", ...args, "--backend", "local"], {
      cwd: ROOT,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...process.env,
        GENARA_HOME: home,
        GENARA_DATA_DIR: path.join(home, "data"),
        GENARA_PROJECTS_DIR: path.join(home, "projects"),
        GENARA_CREDENTIALS_FILE: path.join(home, "credentials.json"),
        GENARA_PAT: "",
      },
    });
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { code, out, err };
  }

  const json = (text: string) => JSON.parse(text) as Record<string, unknown>;
  const rows = (text: string) => {
    const body = JSON.parse(text) as unknown;
    return (Array.isArray(body) ? body : (body as { data: unknown[] }).data) as Record<string, unknown>[];
  };

  it("creates a project and a service, lists them, and deletes the service with its endpoint", async () => {
    const project = await run(["projects", "create", "--name", "Shop", "--json"]);
    expect(project.code).toBe(0);
    expect(json(project.out)).toMatchObject({ slug: "shop" });
    expect(rows((await run(["projects", "list", "--json"])).out)).toMatchObject([{ name: "Shop", slug: "shop" }]);

    const service = await run(["services", "create", "--project", "shop", "--name", "orders", "--base-url", "/orders", "--json"]);
    expect(service.code).toBe(0);
    const serviceId = json(service.out).id as string;

    const endpoint = await run(["endpoints", "create", "--project", "shop", "--service", serviceId, "--name", "List orders", "--method", "GET", "--path", "/orders", "--json"]);
    expect(endpoint.code).toBe(0);
    expect(json(endpoint.out)).toMatchObject({ name: "List orders" });

    const list = await run(["services", "list", "--project", "shop", "--json"]);
    expect(rows(list.out).map((row) => row.baseUrl)).toEqual(["/orders"]);
    // Without --json a list is a table for people, with --details everything as YAML.
    const table = (await run(["services", "list", "--project", "shop"])).out.split("\n");
    expect(table[0]).toMatch(/^NAME +ID +BASE URL +AGE$/);
    expect(table[1]).toStartWith(`orders   ${serviceId}   /orders`);
    expect((await run(["services", "list", "--project", "shop", "--details"])).out).toContain("  baseUrl: /orders");

    // An endpoint uses the service: the delete is refused until it carries the plan of the check.
    const blocked = await run(["services", "delete", serviceId, "--project", "shop"]);
    expect(blocked.code).toBe(4);
    expect(blocked.err).toContain("ERR_SERVICE_IN_USE");
    const check = json((await run(["services", "can-delete", serviceId, "--project", "shop", "--json"])).out);
    const deleted = await run(["services", "delete", serviceId, "--project", "shop", "--cascade", "--plan", String(check.planHash)]);
    expect(deleted.code).toBe(0);
    expect(rows((await run(["services", "list", "--project", "shop", "--json"])).out)).toEqual([]);
  }, 60_000);

  it("refuses a project description the specification cannot hold", async () => {
    const long = await run(["projects", "create", "--name", "Long", "--description", "x".repeat(1001)]);
    expect(long.code).not.toBe(0);
    expect(long.err).toContain("ERR_PROJECT_DESCRIPTION_TOO_LONG");
    const fits = await run(["projects", "create", "--name", "Fits", "--description", "x".repeat(1000)]);
    expect(fits.code).toBe(0);
  }, 60_000);

  it("answers a noun without a verb and a wrong project with exit codes", async () => {
    expect((await run(["services"])).code).toBe(2);
    const missing = await run(["services", "list", "--project", "nope"]);
    expect(missing.code).toBe(1);
    expect(missing.err).toContain("ERR_PROJECT_NOT_FOUND");
  }, 60_000);
});
