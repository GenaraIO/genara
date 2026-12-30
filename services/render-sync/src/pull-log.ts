import { DiskStore, type FileChange, type FileDiff } from '@genara-io/sync';
import { WARN_PREFIX, type PluginWarning } from '../../../packages/core/src/plugins/plugin-warnings';
import { formatWarnings } from '../../../packages/core/src/sync/render';

/** Where a pull says the rest: what the model and the plugins said, and the changed lines. Apart, for those lines are in the code too. */
export type PullFiles = { log: string; diff: string };

export const PULL_FILES: PullFiles = { log: '.genara/pull.log', diff: '.genara/pull.diff' };
/** The only files a dry run writes. */
export const DRY_RUN_FILES: PullFiles = { log: '.genara/dry-run.log', diff: '.genara/dry-run.diff' };

type Spoken = { warnings?: PluginWarning[]; logs?: Record<string, string[]> };

const formatSection = (title: string, lines: string[]): string[] => (lines.length === 0 ? [] : ['', `== ${title}`, ...lines]);

// The second line of a clash names commands that need the .rej, which a dry run does not write.
const formatDiff = ({ diff }: { diff: string }): string => diff.split('\n').filter((line) => !line.startsWith('# genara conflicts lists them')).join('\n').trimEnd();

/** Writes both files in place of those of the pull before; returns the lines that point to them, each only when there is something to read. */
export function writePullFiles(root: string, files: PullFiles, said: Spoken, diffs: (FileChange | FileDiff)[]): string[] {
  const isWarning = (warning: PluginWarning): boolean => warning.isNote !== true;
  // A plugin that renders two services says the same twice.
  const warnings = [...new Set(formatWarnings((said.warnings ?? []).filter(isWarning)))];
  const notes = formatWarnings((said.warnings ?? []).filter((warning) => !isWarning(warning))).map((line) => line.replace('warning: ', ''));
  const logs = Object.entries(said.logs ?? {}).flatMap(([id, lines]) => lines.filter((line) => !line.startsWith(WARN_PREFIX)).map((line) => `${id}: ${line}`));
  const store = new DiskStore(root);
  store.write(files.log, `${[new Date().toISOString(), ...formatSection('warnings', warnings), ...formatSection('notes', [...new Set([...notes, ...logs])])].join('\n')}\n`);
  if (diffs.length === 0) store.remove(files.diff);
  else store.write(files.diff, `${diffs.map(formatDiff).join('\n')}\n`);
  return [
    ...(warnings.length === 0 ? [] : [`${warnings.length} warning${warnings.length === 1 ? '' : 's'} to read: ${files.log}`]),
    ...(diffs.length === 0 ? [] : [`diffs: ${files.diff}`]),
  ];
}
