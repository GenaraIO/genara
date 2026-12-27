import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type InternalAxiosRequestConfig,
} from "axios";
import { handleMockRequest } from "@/mock/server/handle";
import { MOCK_PROJECTS } from "@/mock/data/projects";
import { MOCK_SAMPLE_TOOL, type MockScenario } from "@/mock/scenario";
import { emptyLists } from "@/mock/emptyLists";
import { MOCK_EXPORT_HISTORY, MOCK_EXPORT_RUNS } from "@/mock/data/exports";

// Matches the query string of a request path, to hand the path and the query over separately.
const QUERY_PART = /\?.*$/;

// The project lookup and the project itself: without them a project page shows no frame at all.
const isFrameCall = (method: string, segments: string[]) => {
  const [service, first] = segments;
  if (service === "project-local") return first === "by-slug";
  return service === "project" && method === "GET" && segments.length === 2;
};

function parseBody(data: unknown): Record<string, unknown> {
  if (typeof data !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(data);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function buildQuery(config: InternalAxiosRequestConfig) {
  const query = new URLSearchParams(config.url?.split("?")[1] ?? "");
  for (const [key, value] of Object.entries(config.params ?? {})) {
    if (value === undefined || value === null) continue;
    for (const item of Array.isArray(value) ? value : [value]) query.append(key, String(item));
  }
  return query;
}

function buildResponse(config: InternalAxiosRequestConfig, status: number, data: unknown) {
  return {
    data,
    status,
    statusText: String(status),
    headers: new AxiosHeaders(),
    config,
    request: {},
  };
}

function rejectWith(config: InternalAxiosRequestConfig, status: number, data: unknown) {
  const response = buildResponse(config, status, data);
  return Promise.reject(
    new AxiosError(`Mock ${status}`, AxiosError.ERR_BAD_RESPONSE, config, {}, response),
  );
}

// A loading request stays open until the caller gives up, so an aborted query does not leak.
function waitForever(config: InternalAxiosRequestConfig) {
  return new Promise<never>((_, reject) => {
    config.signal?.addEventListener?.("abort", () =>
      reject(new AxiosError("Mock request aborted", AxiosError.ERR_CANCELED, config)),
    );
  });
}

const SAMPLE_PROJECT_ID = MOCK_PROJECTS[0].id;
let samplesSeeded = false;

const callMock = (method: string, segments: string[], body: Record<string, unknown> = {}) =>
  handleMockRequest({
    method,
    segments: ["project", SAMPLE_PROJECT_ID, ...segments],
    query: new URLSearchParams(),
    body,
  });

const isEmptyList = (segments: string[]) => {
  const body = callMock("GET", segments).body;
  return Array.isArray(body) && body.length === 0;
};

// The shared mock data has no events, functions, jobs or tools; one each lets their lists and edit dialogs show.
function seedSamples() {
  if (samplesSeeded) return;
  samplesSeeded = true;
  const dataTypes = callMock("GET", ["data-types"]).body as { id: string }[] | undefined;
  const services = callMock("GET", ["services"]).body as { id: string }[] | undefined;
  if (isEmptyList(["events"]) && dataTypes?.[0]) {
    callMock("POST", ["events"], {
      name: "OrderPlaced",
      description: "Raised once an order is paid",
      payloadDataTypeId: dataTypes[0].id,
    });
  }
  if (isEmptyList(["functions"]) && services?.[0]) {
    callMock("POST", ["functions"], {
      name: "Send welcome mail",
      description: "Runs right after sign-up",
      serviceId: services[0].id,
    });
  }
  if (isEmptyList(["cron-jobs"])) {
    callMock("POST", ["cron-jobs"], {
      name: "nightly-cleanup",
      description: "Removes carts older than 30 days",
      schedule: "0 3 * * *",
      timezone: "Europe/Berlin",
    });
  }
  if (isEmptyList(["external-tools"])) {
    callMock("POST", ["external-tools"], { name: MOCK_SAMPLE_TOOL, description: "Payments" });
  }
}

// The code each delete answers with while its entry is still referenced, by the list the entry sits in.
const IN_USE_CODES: Record<string, string> = {
  services: "ERR_SERVICE_IN_USE",
  endpoints: "ERR_ENDPOINT_IN_USE",
  "data-types": "ERR_DATA_TYPE_IN_USE",
  events: "ERR_EVENT_IN_USE",
  functions: "ERR_FUNCTION_IN_USE",
  "cron-jobs": "ERR_CRON_JOB_IN_USE",
  "external-tools": "ERR_EXTERNAL_TOOL_IN_USE",
  databases: "ERR_DATABASE_IN_USE",
  enums: "ERR_ENUM_IN_USE",
  "rule-sets": "ERR_RULE_SET_IN_USE",
};

const IN_USE_REFERENCES = {
  canDelete: false,
  references: [
    {
      type: "endpoint",
      label: "Endpoints",
      items: [
        { id: "ref-1", label: "GET /orders/:id (getOrder)" },
        { id: "ref-2", label: "POST /orders (createOrder)" },
        { id: "ref-3", label: "PATCH /orders/:id (updateOrder)" },
        { id: "ref-4", label: "DELETE /orders/:id (deleteOrder)" },
        { id: "ref-5", label: "GET /orders (listOrders)" },
      ],
    },
    {
      type: "function",
      label: "Functions",
      items: [
        { id: "ref-6", label: "Send welcome mail" },
        { id: "ref-7", label: "NATS order.placed" },
      ],
    },
    { type: "flow", label: "Flows", items: [{ id: "ref-8", label: "Checkout" }] },
  ],
};

// "In use": every entry is referenced somewhere, so delete checks list references and deletes are refused.
function answerInUse(config: InternalAxiosRequestConfig, method: string, segments: string[]) {
  if (method === "GET" && segments.at(-1) === "can-delete") return buildResponse(config, 200, IN_USE_REFERENCES);
  if (method !== "DELETE") return null;
  const list = [...segments].reverse().find((segment) => segment in IN_USE_CODES);
  return list ? rejectWith(config, 409, { statusCode: 409, code: IN_USE_CODES[list] }) : null;
}

// Reads the shared mock server does not know; the browser mock answers them so the pages show data.
function answerUnknownRead(method: string, segments: string[]): unknown {
  if (method !== "GET") return undefined;
  const [service, ...rest] = segments;
  const path = rest.join("/");
  if (service === "generator" && path === "exports") return MOCK_EXPORT_RUNS;
  if (service === "generator" && rest.length === 2 && rest[1] === "exports") return MOCK_EXPORT_HISTORY;
  return undefined;
}

// Answers a service call from the in-browser mock server, bent into the chosen data state.
// `pinned`: a gallery cell chose the state for this very request, so the frame rule does not apply.
export function buildMockAdapter(service: string, scenario: MockScenario, pinned = false): AxiosAdapter {
  seedSamples();
  return async (config) => {
    const method = (config.method ?? "get").toUpperCase();
    const path = (config.url ?? "").replace(QUERY_PART, "");
    const segments = [service, ...path.split("/").filter(Boolean).map(decodeURIComponent)];
    const state = !pinned && isFrameCall(method, segments) ? "filled" : scenario;

    if (state === "loading") return waitForever(config);
    if (state === "error") return rejectWith(config, 500, { code: "ERR_INTERNAL" });
    if (state === "inuse") {
      const inUse = answerInUse(config, method, segments);
      if (inUse) return inUse;
    }

    const known = handleMockRequest({
      method,
      segments,
      query: buildQuery(config),
      body: parseBody(config.data),
    });
    const fallback = known.status === 404 ? answerUnknownRead(method, segments) : undefined;
    const result = fallback === undefined ? known : { ...known, status: 200, body: fallback };
    const body = result.bytes
      ? new Blob([new Uint8Array(result.bytes)], { type: result.contentType })
      : result.body;
    const data = state === "empty" && method === "GET" ? emptyLists(body) : body;
    if (result.status >= 400) return rejectWith(config, result.status, data);
    return buildResponse(config, result.status, data);
  };
}
