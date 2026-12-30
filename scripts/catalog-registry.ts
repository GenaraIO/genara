import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { compareVersions } from './cli-release';

// The catalog as it will be once the built plugins are out, for a genara that is pointed at it with GENARA_REGISTRY_URL:
// the built plugins on top of the live registry, answered in the shape of its /public routes.

export type Manifest = Record<string, unknown> & { id: string; version: string; dependencies?: Record<string, string>; extends?: Record<string, string> };
/** The file scripts/build-catalog.ts writes per plugin, and /publish takes. */
export type PluginBody = { version: string; manifest: Manifest; bundle: unknown };
export type CatalogRow = Manifest & { path: string; artifactId: string };
type VersionRow = { version: string; yanked: boolean };
type Artifact = { manifest: Manifest; bundle: unknown };

/** Reads a route of the live registry; null is a 404. */
export type ReadLive = (route: string) => Promise<unknown>;

export const formatRef = ({ id, version }: { id: string; version: string }): string => `${id}@${version}`;

export const readLiveRegistry =
  (base: string): ReadLive =>
  async (route) => {
    const response = await fetch(`${base}${route}`, { signal: AbortSignal.timeout(30_000) });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${base} answered ${response.status} for ${route}`);
    return response.json();
  };

/** The built plugins of a folder, by file name without .json, which is the name of the plugin's folder. */
export function readBodies(dir: string): Map<string, PluginBody> {
  const files = readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  return new Map(files.map((name) => [path.basename(name, '.json'), JSON.parse(readFileSync(path.join(dir, name), 'utf8')) as PluginBody]));
}

export class CatalogStandIn {
  private readonly withheld = new Set<string>();
  private readonly answers = new Map<string, Promise<unknown>>();

  private constructor(
    private readonly readLive: ReadLive,
    private readonly live: Map<string, CatalogRow>,
    private readonly added: Map<string, PluginBody>,
  ) {}

  /** Of the built plugins only those count whose version the live catalog lacks, as the publish step decides it. */
  static async open(readLive: ReadLive, bodies: PluginBody[]): Promise<CatalogStandIn> {
    const rows = (await readLive('/public/catalog')) as CatalogRow[] | null;
    if (!Array.isArray(rows)) throw new Error('the live catalog is not a list');
    const live = new Map(rows.map((row) => [row.path ?? row.id, row]));
    return new CatalogStandIn(readLive, live, new Map(bodies.filter(({ manifest, version }) => live.get(manifest.id)?.version !== version).map((body) => [body.manifest.id, body])));
  }

  /** The plugins that are new or have a new version. */
  listNew(): Manifest[] {
    return [...this.added.values()].map(({ manifest }) => manifest);
  }

  readLiveManifest(id: string): Manifest | undefined {
    return this.live.get(id);
  }

  /** From now on the catalog shows the version before this one, or nothing. */
  withhold(ref: string): void {
    this.withheld.add(ref);
  }

  isWithheld(ref: string): boolean {
    return this.withheld.has(ref);
  }

  /** The newest version on offer, as a row of the catalog. */
  async pickRow(id: string): Promise<CatalogRow | null> {
    const added = this.added.get(id);
    if (added && !this.isWithheld(formatRef(added.manifest))) return { ...added.manifest, path: id, artifactId: this.buildArtifactId(id) };
    const live = this.live.get(id);
    if (!live || !this.isWithheld(formatRef({ id, version: live.version }))) return live ?? null;
    const older = (await this.readLiveVersions(id)).filter(({ version, yanked }) => !yanked && !this.isWithheld(formatRef({ id, version })));
    const newest = older.sort((left, right) => compareVersions(right.version, left.version))[0];
    if (!newest) return null;
    const artifact = (await this.read(`/public/artifacts/${live.artifactId}/${newest.version}`)) as Artifact;
    return { ...artifact.manifest, path: id, artifactId: live.artifactId };
  }

  /** The answer to a GET, null for a 404. */
  async answer(route: string): Promise<unknown> {
    if (route === '/public/catalog') {
      const ids = new Set([...this.live.keys(), ...this.added.keys()]);
      return (await Promise.all([...ids].map((id) => this.pickRow(id)))).filter((row) => row !== null);
    }
    // /public/artifacts/<namespace>/<name>, optionally with /<version>; nothing deeper.
    const match = /^\/public\/artifacts\/([^/]+\/[^/]+)(?:\/([^/]+))?$/.exec(route);
    if (!match) return null;
    const [, artifactId, version] = match;
    const added = [...this.added.values()].find(({ manifest }) => this.buildArtifactId(manifest.id) === artifactId);
    if (added && version === added.version) return { packageVersion: 1, manifest: added.manifest, bundle: added.bundle };
    if (version !== undefined || !added) return this.read(route);
    return [{ version: added.version, publishedAt: new Date().toISOString(), yanked: false, deprecationNote: null }, ...(await this.readLiveVersions(added.manifest.id))];
  }

  // The live registry names a plugin <id of the namespace>/<name>; a plugin it does not have yet goes by its path.
  private buildArtifactId(id: string): string {
    return this.live.get(id)?.artifactId ?? id;
  }

  private async readLiveVersions(id: string): Promise<VersionRow[]> {
    const live = this.live.get(id);
    return live ? (((await this.read(`/public/artifacts/${live.artifactId}`)) as VersionRow[] | null) ?? []) : [];
  }

  private read(route: string): Promise<unknown> {
    const known = this.answers.get(route) ?? this.readLive(route);
    this.answers.set(route, known);
    return known;
  }
}

/** Serves the catalog on a free port of this machine until stop(). */
export function serveCatalog(catalog: CatalogStandIn): { url: string; stop: () => void } {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      if (request.method !== 'GET') return Response.json({ code: 'ERR_READ_ONLY' }, { status: 405 });
      try {
        const body = await catalog.answer(decodeURIComponent(new URL(request.url).pathname));
        return body === null ? Response.json({ code: 'ERR_NOT_FOUND' }, { status: 404 }) : Response.json(body);
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        return Response.json({ code: 'ERR_LIVE_REGISTRY' }, { status: 502 });
      }
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, stop: () => void server.stop(true) };
}
