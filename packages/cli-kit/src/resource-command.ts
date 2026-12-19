import { readFileSync } from "node:fs";
import { readProjectState } from "../../core/src/config";
import { CliError } from "../../core/src/errors";
import { printOutput, type Flags } from "./output";
import {
  buildAnswerError,
  buildBody,
  buildSegments,
  describeOne,
  formatRecord,
  formatTable,
  readName,
  readRows,
  type Resource,
  type ResourceAnswer,
  type ResourceCall,
  type Verb,
} from "./resources";

export type ResourceCommandOptions = {
  call: (request: ResourceCall) => Promise<ResourceAnswer>;
  /** Where the user stands; the linked project of that folder is the default --project. */
  cwd?: string;
  readFile?: (file: string) => string;
};

const readText = (flags: Flags, name: string): string | undefined =>
  typeof flags[name] === "string" ? (flags[name] as string) : undefined;

const readSets = (flags: Flags): string[] =>
  Array.isArray(flags.set)
    ? flags.set.map(String)
    : typeof flags.set === "string"
      ? [flags.set]
      : [];

const isRefused = (answer: ResourceAnswer): boolean => answer.status >= 400;

const readRecord = (answer: ResourceAnswer): Record<string, unknown> =>
  answer.body && typeof answer.body === "object"
    ? (answer.body as Record<string, unknown>)
    : {};

type PlanBody = { params?: { planHash?: string } };

/** `genara <noun> <verb>`: one call to the project API, the answer printed, a refusal as an error with the API's reason. */
export async function runResourceCommand(
  resource: Resource,
  verb: Verb,
  flags: Flags,
  options: ResourceCommandOptions,
): Promise<void> {
  const project =
    readText(flags, "project") ??
    readProjectState(options.cwd ?? process.cwd())?.projectId;
  const target = {
    project,
    service: readText(flags, "service"),
    id: readText(flags, "id"),
  };
  const segments = buildSegments(resource, verb, target);
  if (verb === "list") {
    const answer = await options.call({
      method: "GET",
      segments,
      query: resource.scope === "root" ? { limit: "200" } : undefined,
    });
    if (isRefused(answer)) throw buildAnswerError(resource, verb, answer);
    const rows = readRows(answer.body);
    printOutput(flags, rows, formatTable(rows, resource.columns), {
      data: true,
    });
    return;
  }
  if (verb === "get") {
    const answer = await options.call({ method: "GET", segments });
    if (isRefused(answer)) throw buildAnswerError(resource, verb, answer);
    printOutput(flags, answer.body, formatRecord(readRecord(answer)), {
      data: true,
    });
    return;
  }
  if (verb === "create" || verb === "update") {
    const body = buildBody(
      readText(flags, "data"),
      readSets(flags),
      options.readFile ?? ((file) => readFileSync(file, "utf8")),
    );
    if (Object.keys(body).length === 0)
      throw new CliError(
        "usage",
        `${resource.noun} ${verb} needs fields`,
        "Give them with --set key=value or --data <json|@file>.",
      );
    const answer = await options.call({
      method: verb === "create" ? "POST" : "PATCH",
      segments,
      body,
    });
    if (isRefused(answer)) throw buildAnswerError(resource, verb, answer);
    const record = readRecord(answer);
    printOutput(flags, answer.body, [
      `${verb === "create" ? "created" : "updated"} ${describeOne(resource)} ${readName(record)} (${String(record.id ?? "")})`,
    ]);
    return;
  }
  const first = await options.call({ method: "DELETE", segments });
  const plan = (first.body as PlanBody | undefined)?.params?.planHash;
  if (first.status === 409 && plan !== undefined && flags.cascade === true) {
    // The second call carries the plan of the list the first one answered, so it deletes only what was shown.
    const second = await options.call({
      method: "DELETE",
      segments,
      query: { cascade: "true", plan },
    });
    if (isRefused(second)) throw buildAnswerError(resource, verb, second);
    printOutput(flags, second.body ?? { success: true }, [
      `deleted ${describeOne(resource)} ${target.id} with what pointed at it`,
    ]);
    return;
  }
  if (isRefused(first)) throw buildAnswerError(resource, verb, first);
  printOutput(flags, first.body ?? { success: true }, [
    `deleted ${describeOne(resource)} ${target.id}`,
  ]);
}
