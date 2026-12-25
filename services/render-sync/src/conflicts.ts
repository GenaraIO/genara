import path from 'node:path';
import type { Command } from 'commander';
import { DiskStore, listConflicts, printPlace, REJECT_SUFFIX, resolvePlaces, type OpenConflict, type OpenPlace, type Resolution } from '@genara-io/sync';
import type { FileStore } from '@genara-io/engine';
import { flagsOf } from '../../../packages/cli-kit/src/commander';
import { printOutput } from '../../../packages/cli-kit/src/output';
import { CliError } from '../../../packages/core/src/errors';
import { commandFor } from './program.js';
import { findPullRoot } from './run';

// `genara conflicts` and `genara resolve`: what a pull left open, place by place, without an editor or a question.

export type ResolveOptions = { take?: string; theirs?: boolean; mine?: boolean };

const indent = (text: string, by: string): string[] => text.replace(/\n$/, '').split('\n').map((line) => `${by}${line}`);

function describePlace(place: OpenPlace): string[] {
  return [
    `  place ${place.number}, line ${place.line}${place.fits ? '' : ' (your file has changed here since: merge it by hand)'}`,
    ...(place.change.length > 0 ? ['    the render changed:', ...place.change.map((line) => `      ${line}`)] : []),
    '    --take replaces your lines (-) by the ones of the render (+):',
    ...indent(printPlace(place), '      '),
  ];
}

function describeConflict(conflict: OpenConflict): string[] {
  const head = conflict.file;
  if (conflict.kind === 'places') return [head, ...conflict.places.flatMap(describePlace)];
  if (conflict.kind === 'deleted') return [head, '  the render no longer has this file, and you edited it: --theirs deletes it, --mine keeps it'];
  if (conflict.kind === 'renamed') return [head, `  the render has this file as ${conflict.to}, which could not be moved: move your edits by hand, then --mine`];
  return [head, `  see ${head}${REJECT_SUFFIX}: merge it by hand, then --mine`];
}

const NEXT = 'next: genara resolve <file> --take <n,n> takes places from the render, --theirs all of them, --mine keeps your file; or edit the file by hand, then --mine';

/** The lines of `genara conflicts`: each file with its places, then how to go on. */
export const formatConflicts = (conflicts: OpenConflict[]): string[] => (conflicts.length === 0 ? ['no conflicts'] : [...conflicts.flatMap(describeConflict), NEXT]);

/** The conflict of a file named from the folder the command runs in or from the project folder, with or without .rej. */
export function findConflict(conflicts: OpenConflict[], root: string, file: string, cwd = process.cwd()): OpenConflict {
  const plain = file.endsWith(REJECT_SUFFIX) ? file.slice(0, -REJECT_SUFFIX.length) : file;
  const names = [path.relative(root, path.resolve(cwd, plain)), path.normalize(plain)].map((name) => name.split(path.sep).join('/'));
  const found = conflicts.find((conflict) => names.includes(conflict.file));
  if (found) return found;
  throw new CliError('not_found', `${file} has no conflict`, conflicts.length === 0 ? 'No file has one.' : `These have one: ${conflicts.map((conflict) => conflict.file).join(', ')}`);
}

// Numbers with commas or blanks between them: 1,3 or "1 3".
const NUMBERS = /^\d+(?:[\s,]+\d+)*$/;

function readTake(take: string, places: OpenPlace[]): number[] {
  const numbers = NUMBERS.test(take.trim()) ? take.trim().split(/[\s,]+/).map(Number) : [];
  const unknown = numbers.filter((number) => number < 1 || number > places.length);
  if (numbers.length > 0 && unknown.length === 0) return numbers;
  throw new CliError('usage', unknown.length > 0 ? `there is no place ${unknown.join(', ')}` : `--take needs numbers, not ${take}`, `The places are 1${places.length > 1 ? ` to ${places.length}` : ''}, as in --take 1; \`genara conflicts\` shows them.`);
}

/** Finishes the conflict of one file, or some places of it, as the options say. */
export function resolveConflict(store: FileStore, conflict: OpenConflict, options: ResolveOptions): Resolution {
  const { file } = conflict;
  const decided = [options.take !== undefined, options.theirs === true, options.mine === true].filter(Boolean).length;
  if (decided === 0) throw new CliError('usage', `how should ${file} be resolved?`, 'Add --take <n,n>, --theirs or --mine; `genara conflicts` shows the places.');
  if (options.theirs && decided > 1) throw new CliError('usage', '--theirs takes every place, so it stands alone', 'Use --take <n,n> --mine to take some and keep your version of the rest.');

  if (conflict.kind === 'places') {
    const take = options.theirs ? 'all' : options.take === undefined ? [] : readTake(options.take, conflict.places);
    const result = resolvePlaces(store, file, conflict.places, { take, keepRest: options.mine === true });
    if (result.misfits.length === 0) return result;
    throw new CliError('conflict', `your file has changed at place ${result.misfits.join(', ')}, so nothing was written`, `Edit ${file} by hand there, then \`genara resolve ${file} --mine\`; \`genara conflicts\` shows the lines.`);
  }
  if (options.take !== undefined) throw new CliError('usage', `${file} has no places to take`, 'It is about the file as a whole: --mine, or what `genara conflicts` says.');
  if (options.theirs && conflict.kind !== 'deleted') throw new CliError('usage', `the render's version of ${file} cannot be put in place`, 'Merge it by hand, then use --mine.');
  if (options.theirs) store.remove(file);
  store.remove(`${file}${REJECT_SUFFIX}`);
  return { file, taken: 0, left: 0, deleted: options.theirs === true, misfits: [] };
}

function formatResolution(result: Resolution, open: number): string[] {
  const done = result.deleted ? 'deleted' : result.taken > 0 ? `${result.taken} taken from the render` : 'your version kept';
  const left = result.left > 0 ? `, ${result.left} still open and numbered anew` : ', resolved';
  return [`  ${result.file}: ${done}${left}`, open > 0 ? `${open} file(s) still in conflict: genara conflicts shows them` : 'no conflicts left'];
}

/** `conflicts` and `resolve` on the program; their words also stand in package.json. */
export function registerConflicts(program: Command): void {
  commandFor(program, ['conflicts'])
    .description('show each place where your edits and the last render meet')
    .argument('[file]', 'only this file')
    .addHelpText('after', `
A pull keeps your edits. Where the render changed the same lines, the file keeps your version and the place stays open.
Every place shows what the render changed and what taking it does to your file. The .rej file beside it holds the same
as a patch. --json gives files, places and lines.

Examples:
  genara conflicts
  genara conflicts services/shop/src/orders/orders.service.ts
  genara conflicts --json`)
    .action((file: string | undefined, options: object) => {
      const root = findPullRoot();
      const all = listConflicts(new DiskStore(root));
      const conflicts = file === undefined ? all : [findConflict(all, root, file)];
      printOutput(flagsOf(options), { conflicts }, formatConflicts(conflicts), { data: true });
    });

  commandFor(program, ['resolve'])
    .description('finish a conflict: take places from the render, or keep your version')
    .argument('<file>', 'the file in conflict')
    .option('--take <numbers>', 'the places to take from the render, by the numbers genara conflicts shows: 1,3')
    .option('--theirs', "take every place from the render, or its delete of the file")
    .option('--mine', 'keep your version of everything that is not taken')
    .addHelpText('after', `
Places that are not taken stay open; with --mine they are done as well. When nothing is open the .rej file goes. If
neither version is right, edit the file by hand and finish with --mine.

Examples:
  genara resolve services/shop/src/orders/orders.service.ts --take 1,3
  genara resolve services/shop/src/orders/orders.service.ts --take 2 --mine
  genara resolve services/shop/src/orders/orders.service.ts --theirs`)
    .action((file: string, options: ResolveOptions) => {
      const root = findPullRoot();
      const store = new DiskStore(root);
      const result = resolveConflict(store, findConflict(listConflicts(store), root, file), options);
      const open = listConflicts(store).length;
      printOutput(flagsOf(options), { file: result.file, taken: result.taken, left: result.left, deleted: result.deleted, conflicts: open }, formatResolution(result, open));
    });
}
