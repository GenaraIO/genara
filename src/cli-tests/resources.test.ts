import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runResourceCommand } from "../../lib/cli/commands/resources";
import { CliError } from "../../lib/cli/errors";
import { formatHelp, formatOverview } from "../../lib/cli/help";
import { resetOutputMode } from "../../lib/cli/output";
import {
  buildAnswerError,
  buildBody,
  buildResourceSpec,
  buildResourceSpecs,
  buildSegments,
  describeOne,
  findResource,
  formatRecord,
  formatReferences,
  formatResourceOverview,
  formatTable,
  isResourceCommand,
  parseSetValue,
  readName,
  readRows,
  RESOURCES,
  VERBS,
  type ResourceAnswer,
  type ResourceCall,
} from "../../lib/cli/resources";

const services = findResource("services")!;
const endpoints = findResource("endpoints")!;
const processes = findResource("processes")!;
const projects = findResource("projects")!;

const capture = async (run: () => Promise<void>): Promise<string[]> => {
  const lines: string[] = [];
  const realLog = console.log;
  console.log = (line: unknown) => void lines.push(String(line));
  try {
    await run();
  } finally {
    console.log = realLog;
    resetOutputMode();
  }
  return lines;
};

const fail = async (run: () => Promise<unknown>): Promise<CliError> => {
  try {
    await run();
  } catch (error) {
    if (error instanceof CliError) return error;
    throw error;
  }
  throw new Error("did not fail");
};

describe("the resource table", () => {
  it("names every area the API router serves as a CRUD area, each with the five verbs", () => {
    expect(RESOURCES.map((resource) => resource.noun)).toEqual([
      "projects",
      "services",
      "endpoints",
      "processes",
      "data-types",
      "enums",
      "events",
      "cron-jobs",
      "databases",
      "tables",
      "collections",
      "variables",
      "rule-sets",
      "external-tools",
      "workflows",
    ]);
    expect(buildResourceSpecs()).toHaveLength(RESOURCES.length * VERBS.length);
    expect(isResourceCommand("services list")).toBe(true);
    expect(isResourceCommand("services dance")).toBe(false);
    expect(isResourceCommand("render")).toBe(false);
    expect(findResource("nope")).toBeUndefined();
  });

  it("speaks of one data type, not of data-types", () => {
    expect(describeOne(findResource("data-types")!)).toBe("data type");
    expect(describeOne(services)).toBe("service");
  });
});

describe("--set and --data", () => {
  it("parses a JSON value and keeps other text", () => {
    expect(parseSetValue("42")).toBe(42);
    expect(parseSetValue("true")).toBe(true);
    expect(parseSetValue('["a","b"]')).toEqual(["a", "b"]);
    expect(parseSetValue("/orders")).toBe("/orders");
    expect(parseSetValue("List orders")).toBe("List orders");
  });

  it("lays --set over --data, reads @file, and refuses what is no object", async () => {
    const readFile = (file: string) =>
      file === "body.json" ? '{"name":"from-file","baseUrl":"/x"}' : "[1]";
    expect(
      buildBody(
        '{"name":"a","description":"d"}',
        ["name=b", "count=2", "url=a=b"],
        readFile,
      ),
    ).toEqual({ name: "b", description: "d", count: 2, url: "a=b" });
    expect(buildBody("@body.json", [], readFile)).toEqual({
      name: "from-file",
      baseUrl: "/x",
    });
    expect(buildBody(undefined, [], readFile)).toEqual({});
    expect(
      (await fail(async () => buildBody("@list.json", [], readFile))).code,
    ).toBe("usage");
    expect(
      (await fail(async () => buildBody("{not json", [], readFile))).message,
    ).toContain("--data is not JSON");
    expect(
      (
        await fail(async () =>
          buildBody('{"a":"' + "x".repeat(80), [], readFile),
        )
      ).message,
    ).toContain("…");
    expect(
      (await fail(async () => buildBody(undefined, ["novalue"], readFile)))
        .message,
    ).toContain("--set needs key=value");
  });
});

describe("the API path of a resource", () => {
  it("builds root, project and service paths", () => {
    expect(buildSegments(projects, "list", {})).toEqual(["project"]);
    expect(buildSegments(projects, "get", { id: "p1" })).toEqual([
      "project",
      "p1",
    ]);
    expect(buildSegments(services, "list", { project: "shop" })).toEqual([
      "project",
      "shop",
      "services",
    ]);
    expect(
      buildSegments(services, "delete", { project: "shop", id: "s1" }),
    ).toEqual(["project", "shop", "services", "s1"]);
    expect(
      buildSegments(endpoints, "list", { project: "shop", service: "s1" }),
    ).toEqual(["project", "shop", "services", "s1", "endpoints"]);
    expect(
      buildSegments(endpoints, "get", {
        project: "shop",
        service: "s1",
        id: "e1",
      }),
    ).toEqual(["project", "shop", "services", "s1", "endpoints", "e1"]);
    expect(buildSegments(processes, "list", { project: "shop" })).toEqual([
      "project",
      "shop",
      "processes",
    ]);
  });

  it("refuses a missing project or service with a hint", async () => {
    expect(
      await fail(async () => buildSegments(services, "list", {})),
    ).toMatchObject({
      code: "usage",
      hint: expect.stringContaining("--project"),
    });
    expect(
      await fail(async () =>
        buildSegments(endpoints, "list", { project: "shop" }),
      ),
    ).toMatchObject({
      code: "usage",
      hint: expect.stringContaining("services list"),
    });
    expect(
      await fail(async () =>
        buildSegments(processes, "get", { project: "shop", id: "x" }),
      ),
    ).toMatchObject({ code: "usage" });
  });
});

describe("refused answers", () => {
  it("lists what blocks a delete and points at --cascade", () => {
    const answer: ResourceAnswer = {
      status: 409,
      body: {
        code: "ERR_SERVICE_IN_USE",
        params: {
          planHash: "h",
          references: [
            {
              type: "endpoint",
              label: "Endpoints",
              items: [{ id: "e1", label: "GET /orders" }],
            },
          ],
        },
      },
    };
    const error = buildAnswerError(services, "delete", answer);
    expect(error.code).toBe("in_use");
    expect(error.message).toBe(
      "service is still used by:\nEndpoints:\n  GET /orders (e1)",
    );
    expect(error.hint).toContain("--cascade");
    expect(formatReferences([])).toEqual([]);
    expect(
      buildAnswerError(services, "delete", {
        status: 409,
        body: { params: { planHash: "h" } },
      }).message,
    ).toBe("service is still used by:");
  });

  it("names a missing record, a missing project, and validation details", () => {
    expect(
      buildAnswerError(services, "get", {
        status: 404,
        body: { code: "ERR_SERVICE_NOT_FOUND" },
      }),
    ).toMatchObject({
      code: "not_found",
      hint: "Run `genara services list` for the ids.",
    });
    expect(
      buildAnswerError(services, "get", {
        status: 404,
        body: { code: "ERR_PROJECT_NOT_FOUND" },
      }),
    ).toMatchObject({ hint: "Run `genara projects list` for the projects." });
    expect(
      buildAnswerError(projects, "get", { status: 404, body: undefined }),
    ).toMatchObject({
      message: "projects get: not found",
      hint: "Run `genara projects list` for the projects.",
    });
    expect(
      buildAnswerError(services, "create", {
        status: 400,
        body: { details: [{ field: "name", code: "ERR_REQUIRED" }, {}] },
      }),
    ).toMatchObject({
      code: "usage",
      message: "services create refused: name: ERR_REQUIRED, ?: ?",
    });
    expect(
      buildAnswerError(services, "create", {
        status: 409,
        body: { message: "taken" },
      }),
    ).toMatchObject({
      code: "error",
      message: "services create refused: taken",
    });
    expect(
      buildAnswerError(services, "create", { status: 500, body: null }),
    ).toMatchObject({
      message: "services create refused: the API answered 500",
    });
    expect(
      buildAnswerError(services, "create", {
        status: 501,
        body: { code: "ERR_NOT_AVAILABLE" },
      }).message,
    ).toContain("ERR_NOT_AVAILABLE");
  });
});

describe("formatting", () => {
  it("aligns columns and prints records", () => {
    expect(
      formatTable(
        [
          { id: "1", name: "orders", baseUrl: null },
          { id: "22", name: "x", baseUrl: { a: 1 } },
        ],
        ["id", "name", "baseUrl"],
      ),
    ).toEqual(["id  name    baseUrl", "1   orders", '22  x       {"a":1}']);
    expect(formatTable([], ["id"])).toEqual(["(none)"]);
    expect(formatRecord({ id: "1", list: [1], none: undefined })).toEqual([
      "id: 1",
      "list: [1]",
      "none: ",
    ]);
    expect(readRows([{ id: "1" }])).toEqual([{ id: "1" }]);
    expect(readRows({ data: [{ id: "2" }] })).toEqual([{ id: "2" }]);
    expect(readRows({ data: "x" })).toEqual([]);
    expect(readRows(null)).toEqual([]);
    expect(readName({ id: "1", key: "K" })).toBe("K");
    expect(readName({ id: "1", slug: "s" })).toBe("s");
    expect(readName({ id: "1" })).toBe("1");
  });
});

describe("help", () => {
  it("has a spec per verb with the scope options, body options and the id argument where they apply", () => {
    const list = buildResourceSpec(endpoints, "list");
    expect(list.options.map((option) => option.name)).toEqual([
      "project",
      "service",
    ]);
    expect(list.positionals).toEqual([]);
    const create = buildResourceSpec(projects, "create");
    expect(create.options.map((option) => option.name)).toEqual([
      "data",
      "set",
    ]);
    const update = buildResourceSpec(services, "update");
    expect(update.options.map((option) => option.name)).toEqual([
      "project",
      "data",
      "set",
    ]);
    expect(update.positionals[0]).toMatchObject({
      field: "id",
      required: true,
    });
    const remove = buildResourceSpec(services, "delete");
    expect(remove.options.map((option) => option.name)).toEqual([
      "project",
      "cascade",
    ]);
    expect(remove.exits).toHaveLength(1);
    expect(buildResourceSpec(services, "get").exits).toBeUndefined();
  });

  it("groups the resources in the overview, answers help <noun>, and keeps help <noun> <verb>", () => {
    const names = [
      "serve",
      "render",
      "services list",
      "services get",
      "services create",
      "services update",
      "services delete",
    ];
    const overview = formatOverview(names);
    expect(overview).toContain(
      "Resources (each with list, get, create, update, delete):",
    );
    expect(overview).toContain("  services        services of a project");
    expect(overview).not.toContain("  services list");
    expect(overview).not.toContain("  endpoints");
    expect(formatHelp("services", names)).toBe(
      formatResourceOverview(services),
    );
    expect(formatHelp("endpoints", names)).toBeUndefined();
    expect(formatHelp("services delete", names)).toContain("--cascade");
  });
});

type Recorded = ResourceCall & { answer?: ResourceAnswer };

// A fake API that records every call and answers from a script, in order.
function buildFakeApi(answers: ResourceAnswer[]): {
  calls: ResourceCall[];
  call: (request: ResourceCall) => Promise<ResourceAnswer>;
} {
  const calls: Recorded[] = [];
  return {
    calls,
    call: async (request) => {
      calls.push(request);
      const answer = answers.shift();
      if (!answer) throw new Error("no answer scripted");
      return answer;
    },
  };
}

describe("the resource command", () => {
  let home = "";

  beforeAll(() => {
    home = mkdtempSync(path.join(tmpdir(), "genara-resources-"));
    mkdirSync(path.join(home, "linked", ".genara"), { recursive: true });
    writeFileSync(
      path.join(home, "linked", ".genara", "project.json"),
      JSON.stringify({ projectId: "linked-id" }),
    );
    mkdirSync(path.join(home, "bare"), { recursive: true });
  });

  afterAll(() => rmSync(home, { recursive: true, force: true }));

  it("lists as a table, as JSON, and takes the project from the linked folder", async () => {
    const rows = [{ id: "s1", name: "orders", baseUrl: "/orders" }];
    const api = buildFakeApi([
      { status: 200, body: rows },
      { status: 200, body: rows },
    ]);
    const lines = await capture(() =>
      runResourceCommand(
        services,
        "list",
        {},
        { call: api.call, cwd: path.join(home, "linked") },
      ),
    );
    expect(lines).toEqual(["id  name    baseUrl\ns1  orders  /orders"]);
    expect(api.calls[0]).toEqual({
      method: "GET",
      segments: ["project", "linked-id", "services"],
      query: undefined,
    });
    const json = await capture(() =>
      runResourceCommand(
        services,
        "list",
        { json: true, project: "shop" },
        { call: api.call, cwd: path.join(home, "bare") },
      ),
    );
    expect(JSON.parse(json.join(""))).toEqual(rows);
    expect(api.calls[1]!.segments).toEqual(["project", "shop", "services"]);
  });

  it("asks the project list with a limit and reads its page", async () => {
    const api = buildFakeApi([
      {
        status: 200,
        body: { data: [{ id: "p", slug: "shop", name: "Shop" }], total: 1 },
      },
    ]);
    const lines = await capture(() =>
      runResourceCommand(
        projects,
        "list",
        {},
        { call: api.call, cwd: path.join(home, "bare") },
      ),
    );
    expect(lines[0]).toContain("shop  Shop");
    expect(api.calls[0]!.query).toEqual({ limit: "200" });
  });

  it("refuses without a project when the folder is not linked", async () => {
    const api = buildFakeApi([]);
    const error = await fail(() =>
      runResourceCommand(
        services,
        "list",
        {},
        { call: api.call, cwd: path.join(home, "bare") },
      ),
    );
    expect(error.code).toBe("usage");
    expect(api.calls).toHaveLength(0);
  });

  it("gets one record and reports a missing one", async () => {
    const api = buildFakeApi([
      { status: 200, body: { id: "s1", name: "orders" } },
      { status: 404, body: { code: "ERR_SERVICE_NOT_FOUND" } },
      { status: 200, body: "odd" },
    ]);
    const options = { call: api.call, cwd: path.join(home, "linked") };
    expect(
      await capture(() =>
        runResourceCommand(services, "get", { id: "s1" }, options),
      ),
    ).toEqual(["id: s1\nname: orders"]);
    expect(
      (
        await fail(() =>
          runResourceCommand(services, "get", { id: "nope" }, options),
        )
      ).code,
    ).toBe("not_found");
    expect(
      await capture(() =>
        runResourceCommand(services, "get", { id: "s1" }, options),
      ),
    ).toEqual([]);
  });

  it("creates and updates from --set and --data and refuses an empty body", async () => {
    const api = buildFakeApi([
      { status: 201, body: { id: "s1", name: "orders" } },
      { status: 200, body: { id: "s1", name: "renamed" } },
      {
        status: 400,
        body: { details: [{ field: "name", code: "ERR_REQUIRED" }] },
      },
    ]);
    const options = {
      call: api.call,
      cwd: path.join(home, "linked"),
      readFile: () => '{"description":"d"}',
    };
    expect(
      await capture(() =>
        runResourceCommand(
          services,
          "create",
          { set: ["name=orders", "baseUrl=/orders"], data: "@x.json" },
          options,
        ),
      ),
    ).toEqual(["created service orders (s1)"]);
    expect(api.calls[0]).toMatchObject({
      method: "POST",
      body: { name: "orders", baseUrl: "/orders", description: "d" },
    });
    expect(
      await capture(() =>
        runResourceCommand(
          services,
          "update",
          { id: "s1", set: "name=renamed" },
          options,
        ),
      ),
    ).toEqual(["updated service renamed (s1)"]);
    expect(api.calls[1]).toMatchObject({
      method: "PATCH",
      segments: ["project", "linked-id", "services", "s1"],
      body: { name: "renamed" },
    });
    expect(
      (
        await fail(() =>
          runResourceCommand(services, "create", { set: ["name="] }, options),
        )
      ).code,
    ).toBe("usage");
    expect(
      (await fail(() => runResourceCommand(services, "create", {}, options)))
        .message,
    ).toBe("services create needs fields");
  });

  it("deletes, stops on a blocked delete, and cascades with the plan it was shown", async () => {
    const blocked: ResourceAnswer = {
      status: 409,
      body: {
        params: {
          planHash: "plan-1",
          references: [
            {
              type: "endpoint",
              label: "Endpoints",
              items: [{ id: "e1", label: "GET /x" }],
            },
          ],
        },
      },
    };
    const api = buildFakeApi([
      { status: 200, body: { success: true } },
      blocked,
      blocked,
      { status: 200, body: { success: true } },
      blocked,
      { status: 409, body: { params: { planHash: "plan-2" } } },
      { status: 204, body: undefined },
      { status: 404, body: { code: "ERR_SERVICE_NOT_FOUND" } },
    ]);
    const options = { call: api.call, cwd: path.join(home, "linked") };
    expect(
      await capture(() =>
        runResourceCommand(services, "delete", { id: "s1" }, options),
      ),
    ).toEqual(["deleted service s1"]);
    const stopped = await fail(() =>
      runResourceCommand(services, "delete", { id: "s1" }, options),
    );
    expect(stopped.code).toBe("in_use");
    expect(api.calls).toHaveLength(2);
    expect(
      await capture(() =>
        runResourceCommand(
          services,
          "delete",
          { id: "s1", cascade: true },
          options,
        ),
      ),
    ).toEqual(["deleted service s1 with what pointed at it"]);
    expect(api.calls[3]).toEqual({
      method: "DELETE",
      segments: ["project", "linked-id", "services", "s1"],
      query: { cascade: "true", plan: "plan-1" },
    });
    // The plan changed between the two calls: the second is refused and the command says so.
    expect(
      (
        await fail(() =>
          runResourceCommand(
            services,
            "delete",
            { id: "s1", cascade: true },
            options,
          ),
        )
      ).code,
    ).toBe("in_use");
    expect(
      await capture(() =>
        runResourceCommand(
          services,
          "delete",
          { id: "s1", json: true },
          options,
        ),
      ),
    ).toEqual([JSON.stringify({ success: true }, null, 2)]);
    expect(
      (
        await fail(() =>
          runResourceCommand(services, "delete", { id: "nope" }, options),
        )
      ).code,
    ).toBe("not_found");
  });
});

describe("the commands as a process against the local database", () => {
  const ENTRY = path.resolve(import.meta.dir, "../cli/main.ts");
  const ROOT = path.resolve(import.meta.dir, "../..");
  let home = "";

  beforeAll(() => {
    home = mkdtempSync(path.join(tmpdir(), "genara-resources-db-"));
  });

  afterAll(() => rmSync(home, { recursive: true, force: true }));

  // The development entry finds its migrations in the working directory, so the commands run from the project.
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
        GENARA_RENDER_INLINE: "1",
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
