import path from 'node:path';
import { sha256 } from '@genara-io/plugin-sdk';
import { applyChangeSet, diffRenders, type ChangeOp, type ChangeSet, type FileStore } from '@genara-io/engine';
import { buildCommandFormatters, pickFormatter, type CommandFormatter, type FormatSetup, type FormatterLookup, type MissingFormatter } from './formatter';

/**
 * The render as the server made it, unformatted: a cache of the base each later change applies to. The server
 * sends the old render of every file it changes (`previous`), so a missing copy costs nothing then; the copy
 * only stands in for a server that does not send it yet.
 */
export const RENDER_COPY_DIR = '.genara/render/';

/** The old, unformatted render of the files a change set touches, as the server rendered the previous spec. */
export type PreviousRender = ReadonlyMap<string, string>;

const copyPath = (file: string): string => `${RENDER_COPY_DIR}${file}`;

export type FormattedChangeSet = {
  /** The edits as they apply to the formatted files on disk. */
  changeSet: ChangeSet;
  /** The new unformatted render per touched path; null removes the copy. */
  copies: Map<string, string | null>;
  /** Formatters a package.json declares that are not installed: those files stay unformatted. */
  missing: MissingFormatter[];
  /** True when .genara/project.json names format commands this computer has not allowed. */
  blocked: boolean;
  /** One line per format command that failed; those files stay unformatted. */
  failures: string[];
};

const NO_COMMANDS: FormatSetup = { declared: [], allowed: true };

// The server's edit on the old render; a copy it does not fit is stale and dropped.
const applyRaw = (rawOld: string, op: ChangeOp & { op: 'edit' }): string | undefined => {
  const result = applyChangeSet(new Map([[op.path, rawOld]]), { ops: [op] });
  return result.conflicts.length > 0 ? undefined : result.files.get(op.path);
};

type PickFormatter = (root: string, file: string, cache: Map<string, FormatterLookup>, commands: CommandFormatter[]) => FormatterLookup;

/** The raw text a change starts from: the server's old render, the kept copy, or the file itself while it is still exactly the old render. */
const readRawBase = (store: FileStore, pending: Map<string, string | null>, previous: PreviousRender, file: string, expectedSha256: string | undefined): string | undefined => {
  const copy = pending.has(file) ? pending.get(file)! : (previous.get(file) ?? store.read(copyPath(file)));
  if (copy !== null) return copy;
  const disk = store.read(file);
  return disk !== null && expectedSha256 !== undefined && sha256(disk) === expectedSha256 ? disk : undefined;
};

/**
 * Turns the server's edits on the unformatted render into edits on the files as the project's formatter
 * leaves them: old and new render are formatted the same way, and only their difference is applied.
 * Hand edits outside that difference stay; a file without a formatter gets the server's edits unchanged.
 */
export async function formatChangeSet(root: string, store: FileStore, changeSet: ChangeSet, pick: PickFormatter = pickFormatter, setup: FormatSetup = NO_COMMANDS, previous: PreviousRender = new Map()): Promise<FormattedChangeSet> {
  const cache = new Map<string, FormatterLookup>();
  const failures = new Set<string>();
  const commands = setup.allowed ? buildCommandFormatters(root, setup.declared, failures) : [];
  const copies = new Map<string, string | null>();
  const missing = new Map<string, MissingFormatter>();
  const ops: ChangeOp[] = [];

  const formatterFor = (file: string) => {
    const lookup = pick(root, file, cache, commands);
    if (lookup.missing) missing.set(`${lookup.missing.name}:${lookup.missing.dir}`, lookup.missing);
    return lookup.formatter;
  };
  const absolute = (file: string): string => path.resolve(root, file);

  for (const op of changeSet.ops) {
    if (op.op === 'rename') {
      const copy = copies.has(op.from) ? copies.get(op.from)! : (previous.get(op.from) ?? store.read(copyPath(op.from)));
      copies.set(op.from, null);
      if (copy !== null) copies.set(op.to, copy);
      ops.push(op);
      continue;
    }

    const rawOld = readRawBase(store, copies, previous, op.path, op.op === 'create' ? undefined : op.expectedSha256);
    const rawNew = op.op === 'create' ? op.content : op.op === 'edit' && rawOld !== undefined ? applyRaw(rawOld, op) : undefined;
    copies.set(op.path, rawNew ?? null);

    const formatter = formatterFor(op.path);
    const disk = store.read(op.path);
    // The old render as it should stand on disk: unformatted if nobody formatted it yet, else formatted.
    const formattedOld = formatter && rawOld !== undefined ? await formatter.format(rawOld, absolute(op.path)) : null;
    const base = rawOld !== undefined && disk === rawOld ? rawOld : formattedOld;

    if (op.op === 'delete') {
      ops.push(base !== null && base !== undefined ? { ...op, expectedSha256: sha256(base) } : op);
      continue;
    }

    const formattedNew = formatter && rawNew !== undefined ? await formatter.format(rawNew, absolute(op.path)) : null;
    if (formattedNew === null) {
      ops.push(op);
    } else if (op.op === 'create') {
      ops.push({ ...op, content: formattedNew, ...(op.expectedSha256 !== undefined && base ? { expectedSha256: sha256(base) } : {}) });
    } else if (base !== null && base !== undefined && base !== formattedNew) {
      ops.push(...diffRenders(new Map([[op.path, base]]), new Map([[op.path, formattedNew]])).ops);
    } else if (base === null || base === undefined) {
      ops.push(op);
    }
  }
  return { changeSet: { ops }, copies, missing: [...missing.values()], blocked: !setup.allowed, failures: [...failures] };
}

/** Keeps the unformatted render next to the project, whatever happened to the files on disk. */
export function writeRenderCopies(store: FileStore, copies: Map<string, string | null>): void {
  for (const [file, content] of copies) {
    if (content === null) store.remove(copyPath(file));
    else store.write(copyPath(file), content);
  }
}

/** Why some synced files stayed unformatted: one line per missing formatter, the blocked commands, each failed command. */
export const formatHints = (result: Pick<FormattedChangeSet, 'missing' | 'blocked' | 'failures'>): string[] => [
  ...result.missing.map((entry) => `hint: ${entry.dir}/package.json declares ${entry.name}, but it is not installed; synced files stay unformatted until \`bun install\` runs there.`),
  ...(result.blocked ? ['hint: .genara/project.json names format commands this computer has not allowed; run `genara run` in a terminal to allow them, or pass --yes.'] : []),
  ...result.failures.map((failure) => `hint: format command ${failure}; those files stay unformatted.`),
];
