import { McpServer } from '@modelcontextprotocol/server';
import { decode } from '@toon-format/toon';
import { describeFailure, GenaraApiError, registerGenaraTools, SERVER_INSTRUCTIONS, type Backend, type RegisterOptions } from '../src/index';

// The null encodeAsToonIfShorter puts in a list of two or more where an item lacked the key; dropped, so a read equals the JSON one.
const dropFilledNulls = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map((item) => (value.length > 1 && item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).filter(([, field]) => field !== null).map(([key, field]) => [key, dropFilledNulls(field)])) : dropFilledNulls(item)));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, dropFilledNulls(field)]));
  return value;
};

/** A tool answer as a value: JSON, or TOON when the server sent that because it was shorter. */
export const parseJsonOrToon = (text: string): any => {
  try {
    return JSON.parse(text);
  } catch {
    return dropFilledNulls(decode(text));
  }
};

// An HTTP backend like the SaaS one: the core's tests drive the tools through fetch, which each test mocks.
type Credentials = { apiBase: string; sessionId?: string; pat?: string; userId?: string; email?: string };

export const projectRoot = (apiBase: string): string =>
  `${apiBase}/api/project-service`;

export const codegenRoot = (apiBase: string): string =>
  `${apiBase}/api/code-generator-service`;

export const pluginRoot = (apiBase: string): string =>
  `${apiBase}/api/plugin-service`;

export const historyRoot = (apiBase: string): string =>
  `${apiBase}/api/history-service`;

export const workspaceRoot = (apiBase: string): string =>
  `${apiBase}/api/workspace-service`;

// The service names the field it rejected, and a model can only fix what it is told.
export async function reason(response: Response): Promise<string> {
  const text = await response.text().catch(() => '');
  if (!text) return `request failed with ${response.status}`;
  try {
    return describeFailure(JSON.parse(text)) ?? text.slice(0, 500);
  } catch {
    return text.slice(0, 500);
  }
}

export function sessionBackend(credentials: Credentials): Backend {
  const base = projectRoot(credentials.apiBase);

  // A PAT wins over a cookie and needs no exchange of its own: token-service mints a JWT from the
  // raw `authorization: Bearer <pat>` per call, exactly as from the cookie (§5). Empty sessionId
  // and no PAT is the dev stack — a cookie there gets DENIED on 401/403 instead of the bypass user.
  const headers: Record<string, string> = {
    ...(credentials.pat
      ? { authorization: `Bearer ${credentials.pat}` }
      : credentials.sessionId
        ? { cookie: `__Host-sessionId=${credentials.sessionId}` }
        : {}),
    'content-type': 'application/json',
  };

  const requestAt =
    (root: string) =>
    async <T>(method: string, path: string, body?: unknown): Promise<T> => {
      const response = await fetch(`${root}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (response.status === 401 || response.status === 403) {
        const releaseCheck = Boolean(credentials.pat) && response.status === 403;
        throw new GenaraApiError(response.status, releaseCheck ? `refused ${method} ${path}` : 'the signed-in user may not do this');
      }
      if (!response.ok) throw new GenaraApiError(response.status, await reason(response));
      return (await response.json()) as T;
    };

  return {
    who: {
      ...(credentials.userId ? { userId: credentials.userId } : {}),
      ...(credentials.email ? { email: credentials.email } : {}),
      apiBase: credentials.apiBase,
      auth: credentials.pat ? 'personal-access-token' : 'session',
    },
    request: requestAt(base),
    codegen: { request: requestAt(codegenRoot(credentials.apiBase)) },
    pluginService: { request: requestAt(pluginRoot(credentials.apiBase)) },
    history: { request: requestAt(historyRoot(credentials.apiBase)) },
    workspace: { request: requestAt(workspaceRoot(credentials.apiBase)) },
  };
}

/** A server with only the shared tools, every one registered unless the options narrow them. */
export function createServer(fixed?: Backend, options: Partial<RegisterOptions> = {}, registered?: string[]): McpServer {
  const server = new McpServer({ name: 'genara', version: '0.2.0' }, { instructions: SERVER_INSTRUCTIONS });
  const backend = fixed ?? sessionBackend({ apiBase: 'https://app.genara.io', sessionId: 'test-session' });
  registerGenaraTools(server, { readBackend: () => backend, ...(fixed ? { fixed } : {}), ...(registered ? { registered } : {}), ...options });
  return server;
}

export { SERVER_INSTRUCTIONS } from '../src/index';
export type { Backend } from '../src/index';
