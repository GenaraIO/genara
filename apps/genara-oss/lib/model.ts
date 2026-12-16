import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

export const MODEL_PROVIDERS = ['ollama', 'openai', 'anthropic', 'openrouter', 'groq', 'mistral', 'custom'] as const;

export const modelConnectionSchema = z.object({
  provider: z.enum(MODEL_PROVIDERS, { error: 'ERR_MODEL_PROVIDER_INVALID' }).default('custom'),
  baseUrl: z
    .url({ protocol: /^https?$/, error: 'ERR_MODEL_BASE_URL_INVALID' })
    .max(500, 'ERR_MODEL_BASE_URL_INVALID')
    .transform((value) => value.replace(/\/+$/, '')),
  model: z.string().trim().max(200, 'ERR_MODEL_NAME_INVALID').default(''),
  // Omitted keeps the saved key, null or empty removes it.
  apiKey: z.string().trim().max(4000, 'ERR_MODEL_KEY_INVALID').nullish(),
});

export type ModelConnectionInput = z.input<typeof modelConnectionSchema>;
export type ModelConnection = { provider: string; baseUrl: string; model: string; apiKey: string; updatedAt: string };
export type PublicModelConnection = { configured: false; hasKey: false } | { configured: true; provider: string; baseUrl: string; model: string; hasKey: boolean; updatedAt: string };

// GENARA_HOME replaces ~/.genara; the key file lives there and nowhere else.
export const getModelHome = (): string => process.env.GENARA_HOME || join(homedir(), '.genara');
export const getModelFile = (): string => join(getModelHome(), 'model.json');

const storedSchema = z.object({ provider: z.string(), baseUrl: z.string(), model: z.string(), apiKey: z.string(), updatedAt: z.string() });

/** The saved connection, or null when none exists or the file is unreadable. */
export function readModelConnection(): ModelConnection | null {
  const file = getModelFile();
  if (!existsSync(file)) return null;
  try {
    const parsed = storedSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// Written beside the target and renamed, so a crash never leaves half a key file; the mode is set again because rename keeps the temp file's.
export function writeModelConnection(connection: ModelConnection): void {
  mkdirSync(getModelHome(), { recursive: true, mode: 0o700 });
  const file = getModelFile();
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(connection, null, 2)}\n`, { mode: 0o600 });
  chmodSync(temp, 0o600);
  renameSync(temp, file);
}

export const removeModelConnection = (): void => rmSync(getModelFile(), { force: true });

/** What leaves the server: the key never, only whether one is saved. */
export function buildPublicConnection(connection: ModelConnection | null): PublicModelConnection {
  if (!connection) return { configured: false, hasKey: false };
  const { provider, baseUrl, model, apiKey, updatedAt } = connection;
  return { configured: true, provider, baseUrl, model, hasKey: apiKey !== '', updatedAt };
}

/** The connection after a save: the key follows the input rules of modelConnectionSchema. */
export function mergeModelConnection(input: z.output<typeof modelConnectionSchema>, saved: ModelConnection | null, now = new Date()): ModelConnection {
  const apiKey = input.apiKey === undefined ? (saved?.apiKey ?? '') : (input.apiKey ?? '');
  return { provider: input.provider, baseUrl: input.baseUrl, model: input.model, apiKey, updatedAt: now.toISOString() };
}

const jsonError = (status: number, code: string): Response => Response.json({ statusCode: status, code }, { status });

// Only these two calls are forwarded: the proxy is no open door to the provider's other routes.
const FORWARDED: Record<string, string> = { models: 'GET', 'chat/completions': 'POST' };

/** The request body for the provider: a chat without a model gets the saved one; null when the body is no JSON object. */
export function buildUpstreamBody(text: string, fallbackModel: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const body = parsed as Record<string, unknown>;
  if (typeof body.model === 'string' && body.model.trim() !== '') return text;
  return JSON.stringify({ ...body, model: fallbackModel });
}

type SendRequest = (url: string, init: RequestInit) => Promise<Response>;

/** Sends one call to the saved address with the saved key and hands the answer back unbuffered, so a stream reaches the browser as it arrives. */
export async function forwardModelRequest(request: Request, path: string, send: SendRequest = fetch): Promise<Response> {
  const method = FORWARDED[path];
  if (!method) return jsonError(404, 'ERR_NOT_FOUND');
  if (request.method !== method) return jsonError(405, 'ERR_METHOD_NOT_ALLOWED');
  const connection = readModelConnection();
  if (!connection) return jsonError(409, 'ERR_MODEL_NOT_CONFIGURED');

  const headers: Record<string, string> = { accept: request.headers.get('accept') ?? '*/*' };
  if (connection.apiKey) headers.authorization = `Bearer ${connection.apiKey}`;
  let body: string | undefined;
  if (method === 'POST') {
    body = buildUpstreamBody(await request.text(), connection.model) ?? undefined;
    if (body === undefined) return jsonError(400, 'ERR_MODEL_REQUEST_INVALID');
    headers['content-type'] = 'application/json';
  }

  let upstream: Response;
  try {
    // A redirect would carry the key to another host, so it fails instead of being followed.
    upstream = await send(`${connection.baseUrl}/${path}`, { method, headers, body, redirect: 'error', signal: request.signal });
  } catch {
    return jsonError(502, 'ERR_MODEL_UNREACHABLE');
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'content-type': upstream.headers.get('content-type') ?? 'application/json',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    },
  });
}
