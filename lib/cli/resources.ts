import type { CommandSpec, OptionSpec } from "./args";
import { CliError } from "./errors";

export type ResourceScope = "root" | "project" | "service";

/** One resource the command line edits: its noun, the API area it lives under, and the columns of its list. */
export type Resource = {
  noun: string;
  area: string;
  scope: ResourceScope;
  summary: string;
  /** Fields of the list view shown as columns; the rest is under --json or `get`. */
  columns: string[];
  /** A `--set` example for create help. */
  example: string;
};

export const VERBS = ["list", "get", "create", "update", "delete"] as const;

export type Verb = (typeof VERBS)[number];

export const RESOURCES: Resource[] = [
  {
    noun: "projects",
    area: "project",
    scope: "root",
    summary: "local projects",
    columns: ["id", "slug", "name"],
    example: "--set name=Shop",
  },
  {
    noun: "services",
    area: "services",
    scope: "project",
    summary: "services of a project",
    columns: ["id", "name", "baseUrl"],
    example: "--set name=orders --set baseUrl=/orders",
  },
  {
    noun: "endpoints",
    area: "endpoints",
    scope: "service",
    summary: "endpoints of a service",
    columns: ["id", "method", "path", "name"],
    example:
      '--service <id> --set name="List orders" --set method=GET --set path=/orders',
  },
  {
    noun: "processes",
    area: "processes",
    scope: "service",
    summary: "processes of a service",
    columns: ["id", "name", "serviceId"],
    example: "--service <id> --set name=Checkout",
  },
  {
    noun: "data-types",
    area: "data-types",
    scope: "project",
    summary: "data types of a project",
    columns: ["id", "name"],
    example:
      '--data \'{"name":"Order","fields":[{"name":"id","dataTypeId":"STRING","isRequired":true,"isArray":false}]}\'',
  },
  {
    noun: "enums",
    area: "enums",
    scope: "project",
    summary: "enums of a project",
    columns: ["id", "name"],
    example: '--data \'{"name":"Status","values":["OPEN","PAID"]}\'',
  },
  {
    noun: "events",
    area: "events",
    scope: "project",
    summary: "events of a project",
    columns: ["id", "name"],
    example: "--set name=OrderPaid",
  },
  {
    noun: "cron-jobs",
    area: "cron-jobs",
    scope: "project",
    summary: "cron jobs of a project",
    columns: ["id", "name", "schedule"],
    example: '--set name=Cleanup --set schedule="0 3 * * *"',
  },
  {
    noun: "databases",
    area: "databases",
    scope: "project",
    summary: "databases of a project",
    columns: ["id", "name", "kind"],
    example: "--set name=orders-db --set kind=RELATIONAL",
  },
  {
    noun: "tables",
    area: "tables",
    scope: "project",
    summary: "tables of a project",
    columns: ["id", "name", "databaseId"],
    example: "--data @table.json",
  },
  {
    noun: "collections",
    area: "collections",
    scope: "project",
    summary: "collections of a project",
    columns: ["id", "name", "databaseId"],
    example: "--data @collection.json",
  },
  {
    noun: "variables",
    area: "variables",
    scope: "project",
    summary: "environment variables of a project",
    columns: ["id", "key", "value"],
    example: "--set key=LOG_LEVEL --set value=info",
  },
  {
    noun: "rule-sets",
    area: "rule-sets",
    scope: "project",
    summary: "rule sets of a project",
    columns: ["id", "name"],
    example: "--data @rule-set.json",
  },
  {
    noun: "external-tools",
    area: "external-tools",
    scope: "project",
    summary: "external tools of a project",
    columns: ["id", "name"],
    example: "--set name=Stripe",
  },
  {
    noun: "workflows",
    area: "workflows",
    scope: "project",
    summary: "workflows of a project",
    columns: ["id", "name"],
    example: "--set name=Checkout",
  },
];

export const findResource = (noun: string): Resource | undefined =>
  RESOURCES.find((resource) => resource.noun === noun);

export const isResourceCommand = (name: string): boolean => {
  const [noun, verb] = name.split(" ");
  return (
    findResource(noun ?? "") !== undefined &&
    (VERBS as readonly string[]).includes(verb ?? "")
  );
};

export type ResourceCall = {
  method: string;
  segments: string[];
  query?: Record<string, string>;
  body?: unknown;
};
export type ResourceAnswer = { status: number; body: unknown };

const parseJsonText = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new CliError(
      "usage",
      `${what} is not JSON: ${text.length > 60 ? `${text.slice(0, 60)}…` : text}`,
      'Give a JSON object, e.g. \'{"name":"orders"}\', or @file with one.',
    );
  }
};

// A --set word: the key up to the first "=", the value after it (may hold more "=").
const SET_WORD = /^([^=]+)=(.*)$/s;

/** `--set key=value`: a value that parses as JSON is taken as such (42, true, [..], {..}), any other text stays a string. */
export function parseSetValue(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** The body of create and update: --data (JSON or @file) first, then every --set key=value on top. */
export function buildBody(
  data: string | undefined,
  sets: string[],
  readFile: (file: string) => string,
): Record<string, unknown> {
  const base =
    data === undefined
      ? {}
      : parseJsonText(
          data.startsWith("@") ? readFile(data.slice(1)) : data,
          "--data",
        );
  if (typeof base !== "object" || base === null || Array.isArray(base))
    throw new CliError("usage", "--data must be a JSON object");
  const body: Record<string, unknown> = {
    ...(base as Record<string, unknown>),
  };
  for (const word of sets) {
    const match = SET_WORD.exec(word);
    if (!match)
      throw new CliError(
        "usage",
        `--set needs key=value, got "${word}"`,
        "Example: --set name=orders",
      );
    body[match[1]!.trim()] = parseSetValue(match[2]!);
  }
  return body;
}

export type ResourceTarget = {
  project?: string;
  service?: string;
  id?: string;
};

/** The API path of one resource: /project/<key>/<area>/<id>, with /services/<id>/ in between for a service scope. */
export function buildSegments(
  resource: Resource,
  verb: Verb,
  target: ResourceTarget,
): string[] {
  if (resource.scope === "root")
    return target.id === undefined
      ? [resource.area]
      : [resource.area, target.id];
  if (!target.project)
    throw new CliError(
      "usage",
      `${resource.noun} ${verb} needs a project`,
      "Pass --project <slug|id>, or run it in a folder linked with `genara link`.",
    );
  const base = ["project", target.project];
  if (resource.scope === "service") {
    if (!target.service) {
      // The project-wide process list is the one service route that works without a service.
      if (resource.noun === "processes" && verb === "list")
        return [...base, "processes"];
      throw new CliError(
        "usage",
        `${resource.noun} ${verb} needs --service <id>`,
        `Run \`genara services list\` for the ids.`,
      );
    }
    base.push("services", target.service);
  }
  return target.id === undefined
    ? [...base, resource.area]
    : [...base, resource.area, target.id];
}

type ErrorDetail = { field?: string; code?: string };
type ErrorBody = {
  code?: string;
  message?: string;
  details?: ErrorDetail[];
  params?: { planHash?: string; references?: ReferenceGroup[] };
};

export type ReferenceGroup = {
  type: string;
  label: string;
  items: { id: string; label: string }[];
};

/** The lines of a blocked delete: what still points at the resource, one line per item. */
export const formatReferences = (groups: ReferenceGroup[]): string[] =>
  groups.flatMap((group) => [
    `${group.label}:`,
    ...group.items.map((item) => `  ${item.label} (${item.id})`),
  ]);

/** Turns a refused answer into the error the caller sees; a blocked delete names what blocks it. */
export function buildAnswerError(
  resource: Resource,
  verb: Verb,
  answer: ResourceAnswer,
): CliError {
  const body = (answer.body ?? {}) as ErrorBody;
  const plan = body.params?.planHash;
  if (answer.status === 409 && plan !== undefined) {
    const lines = formatReferences(body.params?.references ?? []);
    return new CliError(
      "in_use",
      [`${describeOne(resource)} is still used by:`, ...lines].join("\n"),
      `Pass --cascade to delete it with everything listed.`,
      { status: 409 },
    );
  }
  if (answer.status === 404) {
    const projectMissing =
      resource.scope !== "root" && body.code === "ERR_PROJECT_NOT_FOUND";
    const hint =
      projectMissing || resource.scope === "root"
        ? "Run `genara projects list` for the projects."
        : `Run \`genara ${resource.noun} list\` for the ids.`;
    return new CliError(
      "not_found",
      `${resource.noun} ${verb}: ${body.code ?? "not found"}`,
      hint,
      { status: 404 },
    );
  }
  const details = (body.details ?? []).map(
    (detail) => `${detail.field ?? "?"}: ${detail.code ?? "?"}`,
  );
  const text =
    details.length > 0
      ? details.join(", ")
      : (body.message ?? body.code ?? `the API answered ${answer.status}`);
  return new CliError(
    answer.status === 400 ? "usage" : "error",
    `${resource.noun} ${verb} refused: ${text}`,
    undefined,
    { status: answer.status },
  );
}

const readCell = (value: unknown): string =>
  value === null || value === undefined
    ? ""
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);

/** Rows as aligned columns with a header line; an empty list is one line saying so. */
export function formatTable(
  rows: Record<string, unknown>[],
  columns: string[],
): string[] {
  if (rows.length === 0) return ["(none)"];
  const cells = rows.map((row) =>
    columns.map((column) => readCell(row[column])),
  );
  const widths = columns.map((column, index) =>
    Math.max(column.length, ...cells.map((line) => line[index]!.length)),
  );
  const render = (line: string[]): string =>
    line
      .map((cell, index) =>
        index === line.length - 1 ? cell : cell.padEnd(widths[index]!),
      )
      .join("  ")
      .trimEnd();
  return [render(columns), ...cells.map(render)];
}

/** One record as `key: value` lines; nested values as JSON on one line. */
export const formatRecord = (record: Record<string, unknown>): string[] =>
  Object.entries(record).map(([key, value]) => `${key}: ${readCell(value)}`);

/** What to call a record in a message: its name, key or slug, else its id. */
export const readName = (record: Record<string, unknown>): string =>
  readCell(record.name ?? record.key ?? record.slug ?? record.id);

// The singular of a noun for messages: dashes become spaces, a trailing s goes (data-types -> data type).
const SINGULAR_DASH = /-/g;
const SINGULAR_S = /s$/;

export const describeOne = (resource: Resource): string =>
  resource.noun.replace(SINGULAR_DASH, " ").replace(SINGULAR_S, "");

/** The rows of a list answer: a plain list, or a page `{ data: [...] }` as the project list answers. */
export const readRows = (body: unknown): Record<string, unknown>[] => {
  const rows = Array.isArray(body)
    ? body
    : ((body as { data?: unknown } | null)?.data ?? []);
  return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
};

const PROJECT_OPTION: OptionSpec = {
  name: "project",
  kind: "string",
  value: "slug|id",
  description: "The project; default: the one this folder is linked to.",
};
const SERVICE_OPTION: OptionSpec = {
  name: "service",
  kind: "string",
  value: "id",
  description: "The service the resource belongs to.",
};
const BODY_OPTIONS: OptionSpec[] = [
  {
    name: "data",
    kind: "string",
    value: "json|@file",
    description: "The fields as one JSON object, or @file with it.",
  },
  {
    name: "set",
    kind: "list",
    value: "key=value",
    description:
      "One field; a JSON value is parsed, other text stays a string. Repeatable.",
  },
];

/** The help entry of one `<noun> <verb>`. */
export function buildResourceSpec(resource: Resource, verb: Verb): CommandSpec {
  const name = `${resource.noun} ${verb}`;
  const scopeOptions =
    resource.scope === "root"
      ? []
      : resource.scope === "service"
        ? [PROJECT_OPTION, SERVICE_OPTION]
        : [PROJECT_OPTION];
  const scopeExample = resource.scope === "service" ? " --service <id>" : "";
  const id = {
    name: "id",
    field: "id",
    required: true,
    description: `Id of the ${describeOne(resource)}.`,
  };
  const summaries: Record<Verb, string> = {
    list: `list the ${resource.summary}`,
    get: `show one of the ${resource.summary}`,
    create: `add one of the ${resource.summary}`,
    update: `change one of the ${resource.summary}`,
    delete: `delete one of the ${resource.summary}`,
  };
  const descriptions: Record<Verb, string> = {
    list: `Prints ${resource.columns.join(", ")} of each; --json prints every field.`,
    get: "Prints every field; --json prints the record as the API answers it.",
    create:
      "The fields come from --data and --set; the API checks them and answers the new record.",
    update: "Only the fields given change; the API answers the whole record.",
    delete:
      "Deletes the record. When something still points at it, the command lists what and stops; --cascade deletes it with everything listed.",
  };
  const examples: Record<Verb, string[]> = {
    list: [
      `genara ${name}${scopeExample}`,
      `genara ${name}${scopeExample} --json`,
    ],
    get: [
      `genara ${name}${scopeExample} <id>`,
      `genara ${name}${scopeExample} <id> --json`,
    ],
    create: [
      `genara ${name} ${resource.example}`,
      `genara ${name}${scopeExample} --data @${resource.noun}.json --json`,
    ],
    update: [`genara ${name}${scopeExample} <id> --set name=renamed`],
    delete: [
      `genara ${name}${scopeExample} <id>`,
      `genara ${name}${scopeExample} <id> --cascade --yes`,
    ],
  };
  return {
    name,
    summary: summaries[verb],
    description: descriptions[verb],
    positionals: verb === "list" || verb === "create" ? [] : [id],
    options: [
      ...scopeOptions,
      ...(verb === "create" || verb === "update" ? BODY_OPTIONS : []),
      ...(verb === "delete"
        ? [
            {
              name: "cascade",
              kind: "bool" as const,
              description:
                "Delete everything that still points at the record too.",
            },
          ]
        : []),
    ],
    examples: examples[verb],
    ...(verb === "delete"
      ? {
          exits: [
            "1  something still points at the record and --cascade was not given",
          ],
        }
      : {}),
  };
}

/** Every `<noun> <verb>` help entry. */
export const buildResourceSpecs = (): CommandSpec[] =>
  RESOURCES.flatMap((resource) =>
    VERBS.map((verb) => buildResourceSpec(resource, verb)),
  );

/** The overview of one noun: its verbs, for `genara help <noun>`. */
export function formatResourceOverview(resource: Resource): string {
  return [
    `genara ${resource.noun}: ${resource.summary}`,
    "",
    "Commands:",
    ...VERBS.map(
      (verb) =>
        `  ${resource.noun} ${verb}`.padEnd(28) +
        buildResourceSpec(resource, verb).summary,
    ),
    "",
    `Run \`genara ${resource.noun} <command> --help\` for options and examples.`,
  ].join("\n");
}
