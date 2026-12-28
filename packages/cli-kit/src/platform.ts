import { platformSync, type SyncResponse } from '@genara-io/sync';
import type { Credentials } from '../../core/src/config';
import { CliError, parseRetryAfter } from '../../core/src/errors';

export const DEFAULT_API_BASE = process.env.GENARA_API_BASE ?? 'https://app.genara.io';

/** How long a call to the platform may take before the command gives up: GENARA_TIMEOUT seconds. A render of a large project takes about a minute, so 240 by default. */
export const platformTimeout = (): number => Math.max(1, Number(process.env.GENARA_TIMEOUT) || 240) * 1000;

/**
 * A line on stderr while a call takes longer than a second, so a slow network does not look like a frozen command:
 * only in a terminal, and not with --json or --quiet. The returned function clears it.
 */
export function showWaiting(what: string, stream: NodeJS.WriteStream = process.stderr, argv = process.argv): () => void {
  if (!stream.isTTY || argv.includes('--json') || argv.includes('--quiet')) return () => undefined;
  const started = Date.now();
  let shown = false;
  const timer = setInterval(() => {
    shown = true;
    stream.write(`\r\x1b[Kwaiting for the platform (${what}) … ${Math.round((Date.now() - started) / 1000)} s`);
  }, 1000);
  timer.unref?.();
  return () => {
    clearInterval(timer);
    if (shown) stream.write('\r\x1b[K');
  };
}

/** fetch to the platform with the time limit and the waiting line; a call over the limit ends as a network error. */
export async function platformFetch(url: string, init: RequestInit, what: string, fetcher: typeof fetch = fetch): Promise<Response> {
  const limit = platformTimeout();
  const stop = showWaiting(what);
  try {
    return await fetcher(url, { ...init, signal: init.signal ?? AbortSignal.timeout(limit) });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError') && !init.signal) {
      throw new CliError('network', `the platform did not answer within ${limit / 1000} s (${what})`, 'Check the connection and run it again; GENARA_TIMEOUT=600 waits longer.');
    }
    throw error;
  } finally {
    stop();
  }
}

// Behind the front door, every backend hangs under one origin at its own `exposedAt` prefix.
// A local stack runs them on separate ports instead, so both roots can be pointed elsewhere.
export const authRoot = (apiBase: string): string =>
  process.env.GENARA_AUTH_URL?.replace(/\/$/, '') ?? `${apiBase}/api/auth-service`;

export const codegenRoot = (apiBase: string): string =>
  process.env.GENARA_CODEGEN_URL?.replace(/\/$/, '') ?? `${apiBase}/api/code-generator-service`;

/** The server's answer to a sync, as the engine's syncFolder reads it. */
export type SyncResult = SyncResponse;

/** Raw bodies past this length are cut; a JSON body is parsed whole first, so the cut never breaks it. */
const MAX_RAW_BODY_CHARS = 300;

// Accepts a line that opens with an error name, as "TypeError: x", "Error [ERR_X]: x" or "FATAL ERROR: x"; no stack or source line.
const ERROR_LINE = /^(?:FATAL ERROR|[\w.]*Error(?: \[\w+\])?): /;

/** Why a render crashed: how it ended and the line of stderr that names the error, else the last one. */
const pickCrashReason = (params: unknown): string[] => {
  const { crashed, stderr } = (params ?? {}) as { crashed?: unknown; stderr?: unknown };
  if (typeof crashed !== 'string') return [];
  const lines = typeof stderr === 'string' ? stderr.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('Node.js v')) : [];
  const reason = lines.find((line) => ERROR_LINE.test(line)) ?? lines.at(-1);
  return [reason ? `${crashed}: ${reason.slice(0, MAX_RAW_BODY_CHARS)}` : crashed];
};

/** The plugin lines of a failed render that say what went wrong, as `plugin: line`. */
const collectRenderErrors = (params: unknown): string[] => {
  const logs = (params as { logs?: unknown } | null | undefined)?.logs;
  if (typeof logs !== 'object' || logs === null) return [];
  return Object.entries(logs).flatMap(([plugin, lines]) =>
    Array.isArray(lines) ? lines.filter((line): line is string => typeof line === 'string' && line.startsWith('error')).map((line) => `${plugin}: ${line}`) : [],
  );
};

/** The error code and detail of a JSON error body, or the raw text when the body is not one. */
export function formatErrorBody(text: string): { code: string | null; text: string } {
  const raw = text.slice(0, MAX_RAW_BODY_CHARS);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { code: null, text: raw };
  }
  if (typeof body !== 'object' || body === null) return { code: null, text: raw };
  const { code, detail, message, params } = body as { code?: unknown; detail?: unknown; message?: unknown; params?: unknown };
  const extra = [detail, message].find((value): value is string => typeof value === 'string' && value !== code);
  if (typeof code !== 'string') return { code: null, text: extra ?? raw };
  const lines = [extra ? `${code}: ${extra}` : code, ...collectRenderErrors(params), ...pickCrashReason(params)];
  return { code, text: lines.join('\n  ') };
}

/** The next step for the failures a user can fix; null when there is nothing to suggest. */
export function pickErrorHint(what: string, status: number, code: string | null): string | null {
  if (status === 429) return 'The platform allows only a few syncs in a short time. Wait a few minutes, then run `genara run`.';
  if (code === 'ERR_PROJECT_NOT_FOUND') return 'Check the link with `genara link --list` and the platform address.';
  if (code === 'ERR_EXPORT_ACCESS_UNENFORCED') return 'A service has access rules that no plugin enforces. Install a plugin that enforces access rules, or remove these rules.';
  if (code === 'ERR_RENDER_FAILED') return 'A plugin failed on the current spec; the lines above say why. Fix the project on the platform or update its plugins with `genara install <plugin>`, the next change syncs again.';
  if (code === 'ERR_VALIDATION' && what === 'sync') return 'The platform refused .genara/spec.json, the base of the last sync. Delete that file and run again; the next sync starts over.';
  return null;
}

/** The JSON body of a successful answer; an HTML page or other text means the address points elsewhere. */
async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    const type = response.headers.get('content-type') ?? 'no content type';
    throw new CliError('http_error', `${response.url} answered ${response.status} with ${type}, not JSON`, 'Check the address: GENARA_API_BASE or a GENARA_*_URL points at something that is not the Genara API.');
  }
}

const failed = async (response: Response, what: string): Promise<never> => {
  const body = formatErrorBody(await response.text().catch(() => ''));
  // The guard names the scope it wanted in this header, and only there: the body stays a code.
  const scope = response.headers.get('www-authenticate');
  const tail = scope === null ? body.text : `${body.text} [${scope}]`;
  const message = `${what} failed (${response.status}): ${tail}`;
  const details = { status: response.status, retryAfterMs: parseRetryAfter(response.headers.get('retry-after')) };
  if (response.status === 401) throw new CliError('not_logged_in', message, 'Run `genara login` again; the session or token is no longer valid.', details);
  throw new CliError('http_error', message, pickErrorHint(what, response.status, body.code) ?? undefined, details);
};

export async function login(
  apiBase: string,
  email: string,
  password: string,
): Promise<{ userId: string; email: string; sessionId: string }> {
  const response = await platformFetch(`${authRoot(apiBase)}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, userAgent: 'genara-cli' }),
  }, 'login');
  if (!response.ok) await failed(response, 'login');
  return await readJson<{ userId: string; email: string; sessionId: string }>(response);
}

// A PAT rides as a bearer straight through to token-service /authz.
// This is §10's one exception to "client authorization is discarded" (auth seam [ext_authz]). It needs no cookie exchange.
// Every other credential (browser/password login) is a session id, sent as the front-door cookie.
const authed = (credentials: Credentials): HeadersInit =>
  credentials.pat
    ? { authorization: `Bearer ${credentials.pat}`, 'content-type': 'application/json' }
    : { cookie: `__Host-sessionId=${credentials.sessionId}`, 'content-type': 'application/json' };

export const projectRoot = (apiBase: string): string =>
  process.env.GENARA_PROJECT_URL?.replace(/\/$/, '') ?? `${apiBase}/api/project-service`;

export const pluginRoot = (apiBase: string): string =>
  process.env.GENARA_PLUGIN_URL?.replace(/\/$/, '') ?? `${apiBase}/api/plugin-service`;

export const permissionRoot = (apiBase: string): string =>
  process.env.GENARA_PERMISSION_URL?.replace(/\/$/, '') ?? `${apiBase}/api/permission-service`;

/**
 * Redeems the one-time code the loopback page posted for a session (RFC 7636 PKCE). Sending the
 * verifier here is what makes the code worthless to whatever received the loopback POST alone.
 */
export async function exchangeCliLoginCode(
  apiBase: string,
  code: string,
  codeVerifier: string,
): Promise<{ userId: string; email: string; sessionId: string }> {
  const response = await platformFetch(`${authRoot(apiBase)}/cli-login/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, codeVerifier }),
  }, 'login');
  if (!response.ok) await failed(response, 'CLI login code exchange');
  return await readJson<{ userId: string; email: string; sessionId: string }>(response);
}

/** Renders previousSpec and the current spec upstream and returns the change between them. */
export async function fetchSync(
  credentials: Credentials,
  projectId: string,
  previousSpec?: unknown,
  serviceIds?: string[],
): Promise<SyncResult> {
  // The route and body come from @genara-io/sync, as for every host; the errors and retries are this command line's.
  const request = platformSync({
    apiBase: credentials.apiBase,
    codegenUrl: codegenRoot(credentials.apiBase),
    projectId,
    serviceIds,
    headers: authed(credentials) as Record<string, string>,
    fetch: (async (url: string, init: RequestInit) => {
      const response = await platformFetch(url, init, 'render');
      if (!response.ok) await failed(response, 'sync');
      // Parsed here, so an HTML page gets this command line's hint about the address.
      return Response.json(await readJson<unknown>(response));
    }) as typeof fetch,
  });
  return await request(previousSpec);
}

/**
 * Calls onTick for every change of the project until the server ends the stream (it does so after
 * ~55 s, before the route timeout) or the request is aborted. Heartbeat comments carry no data.
 */
export async function streamChanges(
  credentials: Credentials,
  projectId: string,
  onTick: () => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(`${projectRoot(credentials.apiBase)}/${encodeURIComponent(projectId)}/changes/stream`, {
    headers: { ...authed(credentials), accept: 'text/event-stream' },
    ...(signal ? { signal } : {}),
  });
  if (!response.ok || !response.body) await failed(response, 'change stream');

  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    for (let end = buffer.indexOf('\n\n'); end !== -1; end = buffer.indexOf('\n\n')) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (block.split('\n').some((line) => line.startsWith('data:'))) onTick();
    }
  }
}

/** A project of the platform; owner is the namespace that holds it, a person or an organization, with its name. */
export type ProjectSummary = { id: string; name: string; slug: string; owner?: { id: string; name: string } };

const PROJECT_PAGE_SIZE = 100;
const PROJECT_PAGE_LIMIT = 50;

const readProjectRows = (value: unknown): ProjectSummary[] => {
  const rows = (value as { data?: unknown }).data;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row: { id?: unknown; name?: unknown; slug?: unknown; namespaceId?: unknown; address?: unknown }) => {
    if (typeof row.id !== 'string') return [];
    const project: ProjectSummary = { id: row.id, name: typeof row.name === 'string' ? row.name : row.id, slug: typeof row.slug === 'string' ? row.slug : '' };
    // The address starts with the name of the owner's namespace: raphael_schuetz/genara-oss.
    const ownerName = Array.isArray(row.address) ? row.address[0] : undefined;
    if (typeof row.namespaceId === 'string' && typeof ownerName === 'string') project.owner = { id: row.namespaceId, name: ownerName };
    return [project];
  });
};

type Row = Record<string, unknown>;
type ProjectAddress = { namespaceId: string; slug: string; address: string[] };

const isRow = (value: unknown): value is Row & { id: string } => typeof value === 'object' && value !== null && typeof (value as Row).id === 'string';
const listRows = (answer: unknown): unknown[] => {
  if (Array.isArray(answer)) return answer;
  const data = (answer as { data?: unknown } | null | undefined)?.data;
  return Array.isArray(data) ? data : [answer];
};

async function fetchAddresses(credentials: Credentials, projectIds: string[]): Promise<Map<string, ProjectAddress>> {
  const addresses = new Map<string, ProjectAddress>();
  for (let start = 0; start < projectIds.length; start += PROJECT_PAGE_SIZE) {
    const body = JSON.stringify({ projectIds: projectIds.slice(start, start + PROJECT_PAGE_SIZE) });
    const response = await platformFetch(`${permissionRoot(credentials.apiBase)}/projects/addresses`, { method: 'POST', headers: authed(credentials), body }, 'projects');
    // A platform without this call still sends the slug with the project.
    if (response.status === 404) return addresses;
    if (!response.ok) await failed(response, 'project addresses');
    const { projects } = await readJson<{ projects?: (ProjectAddress & { projectId: string })[] }>(response);
    for (const { projectId, namespaceId, slug, address } of projects ?? []) addresses.set(projectId, { namespaceId, slug, address });
  }
  return addresses;
}

/** The answer with slug, owner and address at each project that comes without a slug; the slug stands right after the name. */
export async function completeProjects(credentials: Credentials, answer: unknown): Promise<unknown> {
  const missing = listRows(answer).flatMap((row) => (isRow(row) && typeof row.slug !== 'string' ? [row.id] : []));
  if (missing.length === 0) return answer;
  const addresses = await fetchAddresses(credentials, missing);
  const complete = (row: unknown): unknown => {
    const found = isRow(row) && typeof row.slug !== 'string' ? addresses.get(row.id) : undefined;
    if (found === undefined) return row;
    const { id, name, slug: _slug, namespaceId: _owner, address: _address, ...rest } = row as Row;
    return { id, name, slug: found.slug, namespaceId: found.namespaceId, address: found.address, ...rest };
  };
  if (Array.isArray(answer)) return answer.map(complete);
  const { data } = answer as { data?: unknown };
  return Array.isArray(data) ? { ...(answer as Row), data: data.map(complete) } : complete(answer);
}

/** Every project the caller can open on the platform, page by page. */
export async function fetchProjects(credentials: Credentials): Promise<ProjectSummary[]> {
  const projects: ProjectSummary[] = [];
  for (let page = 1; page <= PROJECT_PAGE_LIMIT; page += 1) {
    const response = await platformFetch(`${projectRoot(credentials.apiBase)}?page=${page}&limit=${PROJECT_PAGE_SIZE}`, { headers: authed(credentials) }, 'projects');
    if (!response.ok) await failed(response, 'project list');
    const body = await readJson<{ total?: unknown }>(response);
    const rows = readProjectRows(await completeProjects(credentials, body));
    projects.push(...rows);
    if (rows.length === 0 || projects.length >= Number(body.total ?? 0)) break;
  }
  return projects;
}

/** One project by id, as the platform shows it. */
export async function fetchProject(credentials: Credentials, projectId: string): Promise<ProjectSummary> {
  const response = await platformFetch(`${projectRoot(credentials.apiBase)}/${encodeURIComponent(projectId)}`, { headers: authed(credentials) }, 'project');
  if (!response.ok) await failed(response, 'project');
  const [project] = readProjectRows({ data: [await completeProjects(credentials, await readJson<unknown>(response))] });
  if (!project) throw new CliError('http_error', `project ${projectId}: the answer carries no id`);
  return project;
}

// Short names, folders and runs into a folder: only a copy on this computer has them.
const LOCAL_ONLY = new Set(['project-local', 'history-local']);

/**
 * One call to the project API of the platform, in the shape of the local API: the same segments, the answer not thrown,
 * so that a refusal reads the same either way. Local paths start with `project`; the platform serves them under projectRoot.
 */
export async function callPlatformProjectApi(credentials: Credentials, request: { method: string; segments: string[]; query?: Record<string, string>; body?: unknown }): Promise<{ status: number; body: unknown }> {
  const [first = '', ...rest] = request.segments;
  if (LOCAL_ONLY.has(first)) {
    throw new CliError('usage', 'this works only for a project kept on this computer, the platform has no such call', 'Run it inside a local project, or start one with `genara init <name>`.');
  }
  // The project root already names the service, as the model (project-service) or the UI (project) calls it. Every other
  // backend of the model (history-service …) hangs under the front door at its own name.
  const isProject = first === 'project' || first === 'project-service';
  const other = !isProject && /^[a-z][a-z0-9-]*-service$/.test(first);
  const segments = isProject || other ? rest : request.segments;
  const root = other ? `${credentials.apiBase}/api/${first}` : projectRoot(credentials.apiBase);
  const query = request.query && Object.keys(request.query).length > 0 ? `?${new URLSearchParams(request.query)}` : '';
  const url = [root, ...segments.map(encodeURIComponent)].join('/') + query;
  const response = await platformFetch(url, { method: request.method, headers: authed(credentials), body: request.body === undefined ? undefined : JSON.stringify(request.body) }, 'model');
  if (response.status === 401) await failed(response, `${request.method} ${segments.join('/') || 'projects'}`);
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text === '' ? null : JSON.parse(text);
  } catch {
    if (response.ok) throw new CliError('http_error', `${response.url} answered ${response.status} with text, not JSON`, 'Check GENARA_API_BASE or GENARA_PROJECT_URL.');
    body = { code: 'ERR_HTTP', message: text.slice(0, MAX_RAW_BODY_CHARS) };
  }
  return { status: response.status, body };
}
