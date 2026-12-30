import path from 'node:path';
import type { Command } from 'commander';
import { unifiedDiff } from '@genara-io/engine';
import { buildCommandFormatters, DiskStore, pickFormatter, type FormatterLookup } from '@genara-io/sync';
import { flagsOf } from '../../../packages/cli-kit/src/commander';
import { formatPaths, groupBy } from '../../../packages/cli-kit/src/group-lines';
import { printOutput } from '../../../packages/cli-kit/src/output';
import { CliError } from '../../../packages/core/src/errors';
import { readFormatSetup } from '../../../packages/core/src/sync/formatter';
import { findMethod } from './methods';
import { listProjectFiles } from './own-files';
import { commandFor } from './program.js';
import { readPulledRender, type PulledRender } from './pulled-render';
import { findPullRoot } from './run';

// `genara diff`: what the code has that the render does not.

/** The changed lines of one method; without a name those outside of any. */
export type EditedMethod = { name?: string; lines: string[] };
export type EditedFile = { path: string; added: number; removed: number; methods: EditedMethod[] };
export type HandEdits = { edited: EditedFile[]; deleted: string[]; own: { path: string; lines: number }[]; same: number };

// The head of a place in a diff: `@@ -12,3 +14,5 @@`, with the first line on either side.
const PLACE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** The changed lines of a file by the method they stand in, methods in the order of the file. */
export function groupByMethod(file: string, before: string, after: string): EditedMethod[] {
  const [old, now] = [before.split('\n'), after.split('\n')];
  const groups = new Map<string | undefined, string[]>();
  let [left, right] = [0, 0];
  let isInPlace = false;
  for (const line of unifiedDiff(file, before, after).split('\n')) {
    const place = PLACE.exec(line);
    if (place) {
      [left, right] = [Number(place[1]) - 1, Number(place[2]) - 1];
      isInPlace = true;
    } else if (isInPlace) {
      const sign = line[0];
      const text = line.slice(1);
      if ((sign === '+' || sign === '-') && text.trim() !== '') {
        const name = sign === '+' ? findMethod(file, now, right) : findMethod(file, old, left);
        groups.set(name, [...(groups.get(name) ?? []), `${sign}${text}`]);
      }
      if (sign !== '+') left += 1;
      if (sign !== '-') right += 1;
    }
  }
  return [...groups].map(([name, lines]) => (name === undefined ? { lines } : { name, lines }));
}

// Whitespace of any kind and length: a formatter that is not installed here may have moved it.
const squeeze = (text: string): string => text.replace(/\s+/g, '');

// A migration Genara added with an earlier pull: `0_init` or `<time>_genara_<hash>`. The render holds none of them.
const MIGRATION = /\/migrations\/(?:0_init|\d{14}_genara_[0-9a-f]{8})\/migration\.sql$/;

type Format = (file: string, text: string) => Promise<string>;

/** Compares the files of the folder with the render, each as the formatter of the project leaves it. */
export async function compareWithRender(render: PulledRender, files: string[], read: (file: string) => string | null, format: Format): Promise<HandEdits> {
  const edits: HandEdits = { edited: [], deleted: [], own: [], same: 0 };
  for (const [file, raw] of [...render].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (MIGRATION.test(file)) continue;
    const now = read(file);
    if (now === null) {
      edits.deleted.push(file);
      continue;
    }
    const rendered = now === raw || squeeze(now) === squeeze(raw) ? now : await format(file, raw);
    const methods = now === rendered ? [] : groupByMethod(file, rendered, now);
    const count = (sign: string): number => add(methods.map(({ lines }) => countSigned(lines, sign)));
    if (methods.length === 0) edits.same += 1;
    else edits.edited.push({ path: file, added: count('+'), removed: count('-'), methods });
  }
  for (const file of files) {
    if (render.has(file)) continue;
    if (MIGRATION.test(file)) edits.same += 1;
    else edits.own.push({ path: file, lines: (read(file) ?? '').replace(/\n$/, '').split('\n').length });
  }
  return edits;
}

/** The lines without the indent they share, each behind its sign. */
function outdent(lines: string[]): string[] {
  const shared = Math.min(...lines.map((line) => line.slice(1).length - line.slice(1).trimStart().length));
  return lines.map((line) => `${line[0]} ${line.slice(1 + shared)}`);
}

// The names of a whole project take no more lines than this; else each folder has one.
const MANY_LINES = 300;

/** How much a view says: every changed line, how many per method, or how many per folder. */
type View = 'lines' | 'methods' | 'folders';

const formatCount = (added: number, removed: number): string => `${added > 0 ? ` +${added}` : ''}${removed > 0 ? ` -${removed}` : ''}`;
const countSigned = (lines: string[], sign: string): number => lines.filter((line) => line.startsWith(sign)).length;
const countNoun = (many: number, noun: string): string => `${many} ${noun}${many === 1 ? '' : 's'}`;

function formatEdited({ path: file, methods }: EditedFile, view: View): string[] {
  return [
    file,
    ...methods.flatMap(({ name, lines }) => {
      if (view === 'methods') return [`  ${name ?? 'outside of methods'}${formatCount(countSigned(lines, '+'), countSigned(lines, '-'))}`];
      return name === undefined ? outdent(lines).map((line) => `  ${line}`) : [`  ${name}`, ...outdent(lines).map((line) => `    ${line}`)];
    }),
  ];
}

// More folders than this are summed up by the first two parts of their path.
const MANY_FOLDERS = 40;

/** One line per folder: how many of the files lie in it, and what `sum` says of them. */
function formatFolders<T extends { path: string }>(files: T[], sum: (group: T[]) => string): string[] {
  const deep = groupBy(files, (file) => path.posix.dirname(file.path));
  const folders = deep.size <= MANY_FOLDERS ? deep : groupBy(files, (file) => path.posix.dirname(file.path).split('/').slice(0, 2).join('/'));
  return [...folders].map(([folder, group]) => `  ${folder === '.' ? group.map((file) => file.path).join(', ') : `${folder}/: ${countNoun(group.length, 'file')}`}${sum(group)}`);
}

const add = (numbers: number[]): number => numbers.reduce((sum, number) => sum + number, 0);

function buildView({ edited, deleted, own, same }: HandEdits, view: View): string[] {
  const isShort = view === 'folders';
  const blocks = [
    ...(isShort
      ? [edited.length > 0 ? ['files of the render you edited', ...formatFolders(edited, (group) => formatCount(add(group.map(({ added }) => added)), add(group.map(({ removed }) => removed))))] : []]
      : edited.map((file) => formatEdited(file, view))),
    deleted.length > 0 ? ['files of the render that are gone', ...formatPaths(deleted).map((line) => `  ${line}`)] : [],
    own.length === 0
      ? []
      : ['your own files', ...(isShort ? formatFolders(own, (group) => `, ${countNoun(add(group.map(({ lines }) => lines)), 'line')}`) : formatPaths(own.map(({ path: file, lines }) => `${file} ${countNoun(lines, 'line')}`)).map((line) => `  ${line}`))],
    [...(view === 'lines' || edited.length === 0 ? [] : ['the changed lines of one: genara diff <file or folder>']), ...(same > 0 ? [same === 1 ? '1 file is as Genara wrote it' : `${same} files are as Genara wrote them`] : [])],
  ].filter((block) => block.length > 0);
  return blocks.flatMap((block, index) => (index === 0 ? block : ['', ...block]));
}

/** The lines of `genara diff`. For a whole project they name the methods: the changed lines are in the files, and only a file or folder that is named shows them. */
export function formatHandEdits(edits: HandEdits, isWhole: boolean): string[] {
  if (!isWhole) return buildView(edits, 'lines');
  const names = buildView(edits, 'methods');
  return names.length <= MANY_LINES ? names : buildView(edits, 'folders');
}

/** The JSON of a whole project: how many lines of each method changed, in place of the lines. */
export const countLines = ({ edited, ...rest }: HandEdits): object => ({
  edited: edited.map(({ methods, ...file }) => ({ ...file, methods: methods.map(({ name, lines }) => ({ name, added: countSigned(lines, '+'), removed: countSigned(lines, '-') })) })),
  ...rest,
});

/** Whether a file is the one asked for or lies in that folder, named from where the command runs or from the project folder. */
function buildFilter(root: string, asked: string | undefined, cwd = process.cwd()): (file: string) => boolean {
  if (asked === undefined) return () => true;
  const names = [path.relative(root, path.resolve(cwd, asked)), path.normalize(asked)].map((name) => name.split(path.sep).join('/').replace(/\/$/, ''));
  return (file) => names.some((name) => name === '' || name === '.' || file === name || file.startsWith(`${name}/`));
}

/** `diff`: compares the folder with the render of the last pull and writes nothing. */
export async function showDiff(asked: string | undefined): Promise<void> {
  const root = findPullRoot();
  const isAsked = buildFilter(root, asked);
  const render: PulledRender = new Map([...(await readPulledRender(root))].filter(([file]) => isAsked(file)));
  const files = listProjectFiles(root).filter(isAsked);
  if (render.size === 0 && files.length === 0) throw new CliError('not_found', `${asked ?? root} is no file of this project`, 'Name a file or a folder, from here or from the project folder.');
  const store = new DiskStore(root);
  const setup = readFormatSetup(root);
  const commands = setup.allowed ? buildCommandFormatters(root, setup.declared, new Set()) : [];
  const cache = new Map<string, FormatterLookup>();
  const format: Format = async (file, text) => (await pickFormatter(root, file, cache, commands).formatter?.format(text, path.resolve(root, file))) ?? text;
  const edits = await compareWithRender(render, files, (file) => store.read(file), format);
  const isWhole = asked === undefined;
  printOutput(flagsOf({}), isWhole ? countLines(edits) : edits, formatHandEdits(edits, isWhole), { data: true });
}

/** What the model has no place for: what `diff` compares, with examples. */
export function explainDiff(program: Command): void {
  commandFor(program, ['diff']).addHelpText('after', `
Compares the folder with what the last pull rendered: the methods you changed in the files of the render, with how many
lines, then the files you added, then how many are untouched. The changed lines are in the files; name a file or a
folder to see only them. Nothing is written.

Examples:
  genara diff
  genara diff services/shop/src/orders
  genara diff --json`);
}
