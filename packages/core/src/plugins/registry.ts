import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getPluginCacheDir } from '../home';
import { readCredentials } from '../config';
import type { PluginIcons } from './icons';

export const DEFAULT_REGISTRY_URL = 'https://registry.genara.io';

export type RegistryErrorCode = 'ERR_REGISTRY_NOT_CONFIGURED' | 'ERR_REGISTRY_UNAVAILABLE' | 'ERR_REGISTRY_REJECTED' | 'ERR_REGISTRY_BAD_ANSWER';

export class RegistryError extends Error {
  constructor(
    readonly code: RegistryErrorCode,
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

// Replaceable so a test never reaches the network.
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const realFetch: FetchLike = (input, init) => fetch(input, init);

let fetchImpl: FetchLike = realFetch;

export const setRegistryFetch = (impl: FetchLike | null): void => {
  fetchImpl = impl ?? realFetch;
};

/** The registry base without a trailing slash; an empty GENARA_REGISTRY_URL switches the registry off. */
export function getRegistryUrl(): string | null {
  const configured = process.env.GENARA_REGISTRY_URL;
  if (configured === undefined) return DEFAULT_REGISTRY_URL;
  // Trailing slashes only.
  const trimmed = configured.trim().replace(/\/+$/, '');
  return trimmed === '' ? null : trimmed;
}

export type CatalogRow = Record<string, unknown> & { id: string; version: string; path?: string; artifactId?: string };
export type VersionRow = { version: string; publishedAt: string; yanked: boolean; deprecationNote?: string | null };
export type ArtifactPackage = { packageVersion: number; manifest: Record<string, unknown> & { id: string; version: string }; bundle: { formatVersion: number; entry: string; files: Record<string, string> } };

/** The registry's own error code (ERR_ARTIFACT_VERSION_NOT_A_BUMP …) and the fields it names, when the body carries them. */
async function readErrorCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { code?: unknown; details?: unknown };
    if (typeof body.code !== 'string') return null;
    const details = (Array.isArray(body.details) ? body.details : [])
      .map((detail: { field?: unknown; code?: unknown }) => [detail.field, detail.code].filter((part) => typeof part === 'string').join(' '))
      .filter((line: string) => line !== '');
    return details.length > 0 ? `${body.code} (${details.join('; ')})` : body.code;
  } catch {
    return null;
  }
}

/** A CI identity token (GENARA_OIDC_TOKEN) counts only while no GENARA_REGISTRY_TOKEN is set. */
export function readOidcToken(): string | null {
  if (process.env.GENARA_REGISTRY_TOKEN?.trim()) return null;
  return process.env.GENARA_OIDC_TOKEN?.trim() || null;
}

// Ends early through revokeExchangedToken; otherwise the publish token runs out after 15 minutes.
let exchanged: { namespace: string; token: string; expiresAt: number } | null = null;

export const clearExchangedToken = (): void => {
  exchanged = null;
};

/**
 * Trades the CI identity token for a short publish token of one namespace, once per run; a token within a minute of
 * expiry is traded again. The registry takes an identity token only once, so a run cannot publish to a second namespace.
 */
export async function exchangeOidcToken(oidcToken: string, namespace: string): Promise<string> {
  if (exchanged && exchanged.namespace !== namespace)
    throw new RegistryError('ERR_REGISTRY_REJECTED', `This run already publishes to ${exchanged.namespace}, and an identity token counts for one namespace. Publish the plugins of ${namespace} in a job of their own.`);
  if (exchanged && exchanged.expiresAt - Date.now() > 60_000) return exchanged.token;
  const answer = (await requestRegistry('/oidc/token', { method: 'POST', body: JSON.stringify({ token: oidcToken, namespace }) }, {})) as { token?: unknown; expiresAt?: unknown };
  if (typeof answer?.token !== 'string' || typeof answer.expiresAt !== 'string') throw new RegistryError('ERR_REGISTRY_BAD_ANSWER', 'The token exchange answered without a token.');
  exchanged = { namespace, token: answer.token, expiresAt: Date.parse(answer.expiresAt) };
  return answer.token;
}

/** Ends the publish token of this run at POST /oidc/token/revoke; best effort, a failure leaves it to run out. */
export async function revokeExchangedToken(): Promise<void> {
  if (!exchanged) return;
  const { token } = exchanged;
  exchanged = null;
  await requestRegistry('/oidc/token/revoke', { method: 'POST', body: JSON.stringify({ token }) }, {}).catch(() => undefined);
}

/** Credentials for an upload: in CI with an identity token the exchanged publish token, else the read credentials. */
async function buildPublishAuth(pluginId: string): Promise<Record<string, string>> {
  const oidcToken = readOidcToken();
  if (!oidcToken) return buildRegistryAuth();
  // genara/zod publishes to genara, acme/platform/zod to acme/platform.
  const namespace = pluginId.slice(0, pluginId.lastIndexOf('/'));
  return { authorization: `Bearer ${await exchangeOidcToken(oidcToken, namespace)}` };
}

/**
 * GENARA_REGISTRY_TOKEN first (CI); with only GENARA_OIDC_TOKEN reads stay anonymous on /public; else what `genara login` stored: a PAT as bearer, a session as the front-door cookie.
 * registry.genara.io is the same front door as app.genara.io, so the login credentials are its credentials.
 */
export function buildRegistryAuth(): Record<string, string> {
  const token = process.env.GENARA_REGISTRY_TOKEN?.trim();
  if (token) return { authorization: `Bearer ${token}` };
  if (readOidcToken()) return {};
  const credentials = readCredentials();
  if (credentials?.pat) return { authorization: `Bearer ${credentials.pat}` };
  if (credentials?.sessionId) return { cookie: `__Host-sessionId=${credentials.sessionId}` };
  return {};
}

/** Where a read goes: the signed-in route with credentials, else /public, which lists only listed and seeded plugins. */
export const buildReadRoute = (route: string, auth: Record<string, string> = buildRegistryAuth()): string =>
  Object.keys(auth).length > 0 ? route : `/public${route}`;

async function requestRegistry(route: string, init: RequestInit = {}, auth: Record<string, string> = buildRegistryAuth()): Promise<unknown> {
  const base = getRegistryUrl();
  if (!base) throw new RegistryError('ERR_REGISTRY_NOT_CONFIGURED', 'GENARA_REGISTRY_URL is empty.', 503);
  let response: Response;
  try {
    response = await fetchImpl(`${base}${route}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...auth, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new RegistryError('ERR_REGISTRY_UNAVAILABLE', `Registry ${base} is not reachable: ${error instanceof Error ? error.message : String(error)}`, 503);
  }
  if (!response.ok) {
    const code = response.status >= 500 ? 'ERR_REGISTRY_UNAVAILABLE' : 'ERR_REGISTRY_REJECTED';
    const reason = await readErrorCode(response);
    throw new RegistryError(code, `Registry ${base} answered ${response.status} for ${route}${reason ? `: ${reason}` : ''}.`, response.status === 404 ? 404 : response.status >= 500 ? 503 : 502);
  }
  try {
    return await response.json();
  } catch {
    throw new RegistryError('ERR_REGISTRY_BAD_ANSWER', `Registry answered ${route} with something that is not JSON.`);
  }
}

const encodePin = (pin: string): string => pin.split('/').map(encodeURIComponent).join('/');

export async function readRegistryCatalog(): Promise<CatalogRow[]> {
  const rows = await requestRegistry(buildReadRoute('/catalog'));
  if (!Array.isArray(rows)) throw new RegistryError('ERR_REGISTRY_BAD_ANSWER', 'The registry catalog is not a list.');
  return rows.filter((row): row is CatalogRow => typeof row === 'object' && row !== null && typeof (row as CatalogRow).id === 'string' && typeof (row as CatalogRow).version === 'string').map((row) => withIconAddresses(row));
}

/** The registry names a plugin's pictures by path (/public/icons/<sha256>.png); outside it they need its address. */
export function withIconAddresses(row: CatalogRow, registry: string | null = getRegistryUrl()): CatalogRow {
  const absolute = (value: unknown): unknown => (registry && typeof value === 'string' && value.startsWith('/') ? `${registry.replace(/\/$/, '')}${value}` : value);
  return 'iconUrl' in row || 'iconDarkUrl' in row ? { ...row, iconUrl: absolute(row.iconUrl), iconDarkUrl: absolute(row.iconDarkUrl) } : row;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const storedIds = new Map<string, Promise<string>>();

/**
 * The registry stores a plugin under its namespace's id, `<namespace uuid>/<name>`, and its artifact routes take only
 * that; genara/zod is the display path. The catalog row carries the stored id (artifactId); a plugin it does not list,
 * a private one, is looked up by path, which needs a login. A pin that starts with a uuid is the stored id already.
 */
export function readStoredArtifactId(pin: string): Promise<string> {
  if (UUID.test(pin.split('/')[0] ?? '')) return Promise.resolve(pin);
  let found = storedIds.get(pin);
  if (!found) {
    found = (async () => {
      // A catalog that cannot be read leaves the path as it is: the read that follows says what is wrong.
      const rows = await readRegistryCatalog().catch(() => [] as CatalogRow[]);
      const row = rows.find((entry) => (entry.path ?? entry.id) === pin || entry.id === pin);
      if (typeof row?.artifactId === 'string') return row.artifactId;
      if (Object.keys(buildRegistryAuth()).length === 0) return pin;
      const answer = (await requestRegistry(`/artifact-lookup?path=${encodeURIComponent(pin)}`).catch(() => null)) as { artifactId?: unknown } | null;
      return typeof answer?.artifactId === 'string' ? answer.artifactId : pin;
    })();
    storedIds.set(pin, found);
  }
  return found;
}

export async function readRegistryVersions(pin: string): Promise<VersionRow[]> {
  const rows = await requestRegistry(buildReadRoute(`/artifacts/${encodePin(await readStoredArtifactId(pin))}`));
  if (!Array.isArray(rows)) throw new RegistryError('ERR_REGISTRY_BAD_ANSWER', 'The version list is not a list.');
  return rows as VersionRow[];
}

const cacheFile = (pluginPath: string, version: string): string => path.join(getPluginCacheDir(), ...pluginPath.split('/'), version, 'artifact.json');

export function readCachedArtifact(pluginPath: string, version: string): ArtifactPackage | null {
  const file = cacheFile(pluginPath, version);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as ArtifactPackage;
  } catch {
    return null;
  }
}

/** One pinned version: the cache under GENARA_HOME first, then the registry, whose answer is cached. */
export async function readRegistryArtifact(pin: string, pluginPath: string, version: string): Promise<ArtifactPackage> {
  const cached = readCachedArtifact(pluginPath, version);
  if (cached) return cached;
  const pkg = (await requestRegistry(buildReadRoute(`/artifacts/${encodePin(await readStoredArtifactId(pin))}/${encodeURIComponent(version)}`))) as ArtifactPackage;
  if (!pkg || typeof pkg !== 'object' || !pkg.manifest || !pkg.bundle) throw new RegistryError('ERR_REGISTRY_BAD_ANSWER', 'The artifact has no manifest or bundle.');
  const file = cacheFile(pluginPath, version);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(pkg), 'utf8');
  return pkg;
}

/** Pushes one plugin to the registry; only ever called on an explicit publish. */
export async function publishRegistryArtifact(manifest: { id: string; version: string }, bundle: unknown, icons: PluginIcons = {}): Promise<{ artifactId: string; path: string; version: string }> {
  const auth = await buildPublishAuth(manifest.id);
  return (await requestRegistry('/publish', { method: 'POST', body: JSON.stringify({ version: manifest.version, manifest, bundle, ...icons }) }, auth)) as { artifactId: string; path: string; version: string };
}
