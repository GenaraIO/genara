import { CliError } from "../../lib/cli/errors";
import type { ResourceAnswer, ResourceCall } from "../../lib/cli/resources";
import {
  startTemporaryServer,
  type TemporaryServer,
} from "../../lib/cli/server-process";
import { openLocalDb } from "./local-db";
import { findServerForCommand } from "./render-project";

/** A way to the project API for the length of one command; close it when done. */
export type ResourceLink = {
  call: (request: ResourceCall) => Promise<ResourceAnswer>;
  close: () => void;
};

/** The API in this process: the local database opened, the router asked directly. */
export async function callLocalApi(
  request: ResourceCall,
): Promise<ResourceAnswer> {
  await openLocalDb();
  const { handleApiRequest } = await import("../server/api/router");
  const answer = await handleApiRequest({
    method: request.method,
    segments: request.segments,
    query: new URLSearchParams(request.query ?? {}),
    body: (request.body ?? {}) as Record<string, unknown>,
  });
  return { status: answer.status, body: answer.body };
}

/** The API of a running web app over HTTP; a 204 has no body. */
export async function callServerApi(
  url: string,
  request: ResourceCall,
  fetchFn: typeof fetch = fetch,
): Promise<ResourceAnswer> {
  const query = new URLSearchParams(request.query ?? {}).toString();
  const response = await fetchFn(
    `${url}/api/${request.segments.map(encodeURIComponent).join("/")}${query ? `?${query}` : ""}`,
    {
      method: request.method,
      headers: { "content-type": "application/json" },
      body:
        request.method === "GET"
          ? undefined
          : JSON.stringify(request.body ?? {}),
    },
  );
  const text = await response.text();
  if (text === "") return { status: response.status, body: undefined };
  try {
    return { status: response.status, body: JSON.parse(text) };
  } catch {
    throw new CliError(
      "error",
      `the web app answered ${response.status} with no JSON`,
      "Run the command again; if it keeps failing, start `genara serve` and look at its output.",
    );
  }
}

export type LinkDeps = {
  findServer?: () => string | null;
  start?: (server: string) => Promise<TemporaryServer>;
  local?: (request: ResourceCall) => Promise<ResourceAnswer>;
};

/**
 * Under the compiled program the calls go to the shipped web app started under node for this command;
 * from a checkout (or with GENARA_RENDER_INLINE) they run in this process. Same split as render and init.
 */
export async function openResourceLink(
  deps: LinkDeps = {},
): Promise<ResourceLink> {
  const server = (deps.findServer ?? findServerForCommand)();
  if (!server)
    return { call: deps.local ?? callLocalApi, close: () => undefined };
  const running = await (deps.start ?? startTemporaryServer)(server);
  return {
    call: (request) => callServerApi(running.url, request),
    close: running.stop,
  };
}
