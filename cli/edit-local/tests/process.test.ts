import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

describe("the commands as a process against the local database", () => {
  const ENTRY = path.resolve(import.meta.dir, "../../core/src/main.ts");
  const ROOT = path.resolve(import.meta.dir, "../../..");
  let home = "";

  beforeAll(() => {
    home = mkdtempSync(path.join(tmpdir(), "genara-resources-db-"));
  });

  afterAll(() => rmSync(home, { recursive: true, force: true }));

  // The core dispatches to edit-local, which reaches the database through `genara serve api` of this checkout.
  async function run(
    args: string[],
  ): Promise<{ code: number; out: string; err: string }> {
    const child = Bun.spawn(["bun", ENTRY, ...args], {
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

  it("creates a project and a service, lists them, and deletes the service with its endpoint", async () => {
    const project = await run([
      "projects",
      "create",
      "--set",
      "name=Shop",
      "--set",
      "slug=shop",
      "--json",
    ]);
    expect(project.code).toBe(0);
    expect(JSON.parse(project.out)).toMatchObject({ slug: "shop" });

    const service = await run([
      "services",
      "create",
      "--project",
      "shop",
      "--set",
      "name=orders",
      "--set",
      "baseUrl=/orders",
      "--json",
    ]);
    expect(service.code).toBe(0);
    const serviceId = JSON.parse(service.out).id as string;

    const endpoint = await run([
      "endpoints",
      "create",
      "--project",
      "shop",
      "--service",
      serviceId,
      "--set",
      "name=List orders",
      "--set",
      "path=/orders",
    ]);
    expect(endpoint.code).toBe(0);
    expect(endpoint.out).toContain("created endpoint List orders");

    const list = await run(["services", "list", "--project", "shop"]);
    expect(list.out).toContain("orders  /orders");

    const blocked = await run([
      "services",
      "delete",
      "--project",
      "shop",
      serviceId,
    ]);
    expect(blocked.code).toBe(1);
    expect(blocked.err).toContain("GET /orders");

    const deleted = await run([
      "services",
      "delete",
      "--project",
      "shop",
      serviceId,
      "--cascade",
    ]);
    expect(deleted.code).toBe(0);
    expect(
      (
        await run(["services", "list", "--project", "shop", "--json"])
      ).out.trim(),
    ).toBe("[]");
  }, 60_000);

  it("answers a noun without a verb and a wrong project with exit codes", async () => {
    expect((await run(["services"])).code).toBe(2);
    const missing = await run(["services", "list", "--project", "nope"]);
    expect(missing.code).toBe(1);
    expect(missing.err).toContain("ERR_PROJECT_NOT_FOUND");
  }, 60_000);
});
