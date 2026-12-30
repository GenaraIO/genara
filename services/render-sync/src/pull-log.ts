import { DiskStore } from '@genara-io/sync';
import { WARN_PREFIX, type PluginWarning } from '../../../packages/core/src/plugins/plugin-warnings';
import { formatWarnings } from '../../../packages/core/src/sync/render';

/** Where a pull says what the model and the plugins said. The changed lines have no file: they are in the code. */
export const PULL_LOG = '.genara/pull.log';
/** The only file a dry run writes. */
export const DRY_RUN_LOG = '.genara/dry-run.log';
// Earlier versions wrote the changed lines there.
const OLD_DIFFS = ['.genara/pull.diff', '.genara/dry-run.diff'];

type Spoken = { warnings?: PluginWarning[]; logs?: Record<string, string[]> };

const formatSection = (title: string, lines: string[]): string[] => (lines.length === 0 ? [] : ['', `== ${title}`, ...lines]);

/** Writes the log in place of the one of the pull before; returns the line that points to it, only when it has warnings. */
export function writePullLog(root: string, file: string, said: Spoken): string[] {
  const isWarning = (warning: PluginWarning): boolean => warning.isNote !== true;
  // A plugin that renders two services says the same twice.
  const warnings = [...new Set(formatWarnings((said.warnings ?? []).filter(isWarning)))];
  const notes = formatWarnings((said.warnings ?? []).filter((warning) => !isWarning(warning))).map((line) => line.replace('warning: ', ''));
  const logs = Object.entries(said.logs ?? {}).flatMap(([id, lines]) => lines.filter((line) => !line.startsWith(WARN_PREFIX)).map((line) => `${id}: ${line}`));
  const store = new DiskStore(root);
  store.write(file, `${[new Date().toISOString(), ...formatSection('warnings', warnings), ...formatSection('notes', [...new Set([...notes, ...logs])])].join('\n')}\n`);
  for (const old of OLD_DIFFS) store.remove(old);
  return warnings.length === 0 ? [] : [`${warnings.length} warning${warnings.length === 1 ? '' : 's'} to read: ${file}`];
}
