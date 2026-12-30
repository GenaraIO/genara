import { SPEC_SNAPSHOT_PATH, type ChangeOp, type ChangeSet, type FileStore } from '@genara-io/engine';
import { readSpecSnapshot, writeSpecSnapshot } from './spec-snapshot';
import { applyDiff, openConflicts, rejects } from './apply';
import { DiskStore } from './disk-store';
import { buildFileChange, type FileChange } from './file-changes';
import { formatChangeSet, writeRenderCopies, type FormattedChangeSet } from './format-sync';
import { findOpenMethods, type OpenMethods } from './open-methods';
import { formatPlaces, joinPlaces, readReject, REJECT_SUFFIX, type Place } from './reject';
import type { FormatSetup, FormatterLookup } from './formatter';

/**
 * The server's answer to a sync: the current spec and the edits from the previous render to it. `previous` holds the old,
 * unformatted render of every file an edit, delete or rename touches; a server before it was added leaves it out.
 */
export type SyncResponse = { spec: unknown; changeSet: ChangeSet; previous?: Record<string, string> };

/** Asks the server for the edits from the render of `previousSpec` (undefined on the first sync) to the current one. */
export type RequestSync = (previousSpec: unknown) => Promise<SyncResponse>;

export type SyncFolderOptions = {
  /** The project folder. */
  root: string;
  requestSync: RequestSync;
  /**
   * The format commands of .genara/project.json and whether this host lets them run. Left out, none run, while prettier or
   * biome still format the files of a project that installed them; false formats nothing.
   */
  format?: FormatSetup | false;
  /** The files of the folder; a DiskStore over root unless given. */
  store?: FileStore;
};

export type SyncFolderResult = {
  /** Files written, merged ones included. */
  written: string[];
  /** The written files that were not there before. */
  created: string[];
  deleted: string[];
  /** Files whose hand edits lay outside the server's edits: written with those edits kept. */
  merged: string[];
  /** Files with a `.rej` beside them, from this sync or an earlier one that is still not merged. */
  conflicts: string[];
  /** The methods whose logic is still to be written, or to be looked at again, per file. */
  methods: OpenMethods[];
  /** What changed in the written files that were there before. */
  changes: FileChange[];
} & Pick<FormattedChangeSet, 'missing' | 'blocked' | 'failures'>;

const noFormatter = (): FormatterLookup => ({});

const touchesSnapshot = (op: ChangeOp): boolean =>
  op.op === 'rename' ? op.from === SPEC_SNAPSHOT_PATH || op.to === SPEC_SNAPSHOT_PATH : op.path === SPEC_SNAPSHOT_PATH;

/** Writes the `.rej` of a file; what an earlier one still holds stays open. */
function writePlaces(store: FileStore, path: string, fresh: Place[]): void {
  const earlier = readReject(store.read(`${path}${REJECT_SUFFIX}`) ?? '');
  const places = earlier.kind === 'places' ? joinPlaces(store.read(path) ?? '', earlier.places, fresh) : fresh;
  store.write(`${path}${REJECT_SUFFIX}`, formatPlaces(path, places));
}

/**
 * One sync of a project folder, as `genara run` does it: the server diffs the spec of the last sync against the current
 * one, the edits land on the files as the project's formatter leaves them, hand edits outside them stay. Where both
 * changed the same lines, the file keeps its own and the render's go next to it as `.rej`; the base moves on. Prints nothing.
 */
export async function syncFolder(options: SyncFolderOptions): Promise<SyncFolderResult> {
  const { root, requestSync } = options;
  const store = options.store ?? new DiskStore(root);
  const result = await requestSync(readSpecSnapshot(store));
  const previous = new Map(Object.entries(result.previous ?? {}));
  const ops = result.changeSet.ops.filter((op) => !touchesSnapshot(op));
  const formatted = await formatChangeSet(root, store, { ops }, options.format === false ? noFormatter : undefined, options.format || undefined, previous);
  const touched = formatted.changeSet.ops.flatMap((op) => {
    if (op.op !== 'create' && op.op !== 'edit') return [];
    const render = op.op === 'create' ? { after: op.content } : formatted.renders.get(op.path);
    return render === undefined ? [] : [{ path: op.path, ...render, own: store.read(op.path) }];
  });
  const applied = applyDiff(store, formatted.changeSet, formatted.renders);
  writeRenderCopies(store, formatted.copies);
  const others = applied.conflicts.filter((conflict) => !applied.places.has(conflict.path));
  for (const [path, text] of rejects(formatted.changeSet, others)) store.write(`${path}${REJECT_SUFFIX}`, text);
  for (const [path, places] of applied.places) writePlaces(store, path, places);
  // Written from the response, not the op: a server-normalized spec would make that edit conflict and pin the base.
  writeSpecSnapshot(store, result.spec);
  const synced = touched.map((file) => ({ ...file, now: store.read(file.path) }));
  return {
    written: applied.changed,
    created: applied.created,
    deleted: applied.deleted,
    merged: applied.drifted,
    conflicts: openConflicts(store, applied.conflicts.map((conflict) => conflict.path)),
    methods: findOpenMethods(synced),
    changes: synced.flatMap(({ path, own, now }) => {
      const change = own === null || now === null ? null : buildFileChange(path, own, now);
      return change === null ? [] : [change];
    }),
    missing: formatted.missing,
    blocked: formatted.blocked,
    failures: formatted.failures,
  };
}

export type PlatformSyncOptions = {
  /** The platform, such as https://app.genara.io. */
  apiBase: string;
  /** A personal access token of someone who may read the project; sent as `authorization: Bearer`. */
  token?: string;
  /** Headers in place of the token, such as a session cookie. */
  headers?: Record<string, string>;
  projectId: string;
  /** Only these services; all when left out. */
  serviceIds?: string[];
  /** The code generator's root when it is not under apiBase, such as a local one in a test. */
  codegenUrl?: string;
  fetch?: typeof fetch;
};

/** The platform's sync route as a RequestSync: POST <code generator>/<project>/sync with the token. */
export function platformSync(options: PlatformSyncOptions): RequestSync {
  const root = (options.codegenUrl ?? `${options.apiBase}/api/code-generator-service`).replace(/\/$/, '');
  const send = options.fetch ?? fetch;
  return async (previousSpec) => {
    const response = await send(`${root}/${encodeURIComponent(options.projectId)}/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(options.token ? { authorization: `Bearer ${options.token}` } : {}), ...options.headers },
      body: JSON.stringify({
        ...(previousSpec !== undefined ? { previousSpec } : {}),
        ...(options.serviceIds?.length ? { serviceIds: options.serviceIds } : {}),
      }),
    });
    // A host with its own error texts checks the answer in its fetch and throws there.
    if (!response.ok) throw new Error(`sync of project ${options.projectId} answered ${response.status}`);
    return (await response.json()) as SyncResponse;
  };
}
