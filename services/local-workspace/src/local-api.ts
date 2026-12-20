import { createInterface } from "node:readline";
import type { ResourceAnswer, ResourceCall } from "../../../packages/cli-kit/src/resources";
import { openLocalDb } from "./local-db";

// The database opens once per process, on the first call.
let dbReady: Promise<unknown> | undefined;

/** The API in this process: the local database opened, the router asked directly. */
export async function callLocalApi(
  request: ResourceCall,
): Promise<ResourceAnswer> {
  await (dbReady ??= openLocalDb());
  const { handleApiRequest } = await import("../../../packages/core/src/server/api/router");
  const answer = await handleApiRequest({
    method: request.method,
    segments: request.segments,
    query: new URLSearchParams(request.query ?? {}),
    body: (request.body ?? {}) as Record<string, unknown>,
  });
  return { status: answer.status, body: answer.body };
}

/**
 * `genara studio api`: one JSON request per line on stdin, one JSON answer per line on stdout, until stdin ends.
 * The other extensions reach the local database this way, without carrying it.
 */
export async function serveApiLines(
  input: NodeJS.ReadableStream = process.stdin,
  write: (line: string) => void = (line) => void process.stdout.write(`${line}\n`),
  call: (request: ResourceCall) => Promise<ResourceAnswer> = callLocalApi,
): Promise<void> {
  // Anything else on stdout would break the protocol: progress lines go to stderr.
  console.log = (...args: unknown[]) => void process.stderr.write(`${args.join(" ")}\n`);
  const lines = createInterface({ input });
  for await (const line of lines) {
    if (line.trim() === "") continue;
    let answer: ResourceAnswer;
    try {
      answer = await call(JSON.parse(line) as ResourceCall);
    } catch (error) {
      answer = { status: 500, body: { code: "ERR_LOCAL_API", message: error instanceof Error ? error.message : String(error) } };
    }
    write(JSON.stringify(answer));
  }
}
