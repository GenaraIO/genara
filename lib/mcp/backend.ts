import { handleApiRequest } from '../../src/server/api/router';
import type { ApiResponse } from '../../src/server/api/respond';
import { describeFailure, GenaraApiError, type Backend, type Requester } from '@genara-io/mcp-core';

export type { Backend } from '@genara-io/mcp-core';

type Dispatch = (request: Parameters<typeof handleApiRequest>[0]) => Promise<ApiResponse>;

// Splits "/abc/services?x=1" into router segments under one service name.
export function parseRoute(service: string, path: string): { segments: string[]; query: URLSearchParams } {
  const url = new URL(path, 'http://local');
  const rest = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  return { segments: [service, ...rest], query: url.searchParams };
}

// An unanswered route says so in words the model can act on.
export function describeFailureOf(response: ApiResponse): string {
  if (response.status === 501) return 'not available in Genara OSS yet';
  return describeFailure(response.body) ?? `request failed with ${response.status}`;
}

const buildRequester =
  (service: string, dispatch: Dispatch): Requester['request'] =>
  async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const { segments, query } = parseRoute(service, path);
    const response = await dispatch({ method, segments, query, body: (body ?? {}) as Record<string, unknown> });
    if (response.status >= 400) throw new GenaraApiError(response.status, describeFailureOf(response));
    if (response.body === undefined) return { success: true } as T;
    // The JSON round trip gives the tools what an HTTP client would get: dates as text, no class instances.
    return JSON.parse(JSON.stringify(response.body)) as T;
  };

/** The tools' backend: project routes, plugin catalog, history and export, all answered in this process. */
export function createLocalBackend(dispatch: Dispatch = handleApiRequest): Backend {
  return {
    who: { apiBase: 'in-process' },
    request: buildRequester('project', dispatch),
    codegen: { request: buildRequester('generator', dispatch) },
    pluginService: { request: buildRequester('plugin', dispatch) },
    history: { request: buildRequester('history', dispatch) },
  };
}
