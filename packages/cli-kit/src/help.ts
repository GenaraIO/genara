import { EXIT } from '../../core/src/errors';

export const EXIT_ROWS: [number, string][] = [
  [EXIT.ok, 'success'],
  [EXIT.error, 'general error'],
  [EXIT.usage, 'wrong usage: unknown command or option, missing argument, or a question without a terminal'],
  [EXIT.notLoggedIn, 'not signed in'],
  [EXIT.conflict, 'conflict: your edit and the render changed the same lines, see genara conflicts'],
  [EXIT.network, 'network or registry unreachable'],
  [EXIT.wouldChange, 'something to pull: only of genara pull --dry-run'],
];

const GLOBAL_LINES: [string, string][] = [
  ['--json', 'Print the result as JSON on stdout; errors become JSON on stderr.'],
  ['--yes', 'Accept every confirmation.'],
  ['--quiet', 'Print no progress lines.'],
  ['--no-color', 'Plain text without colour.'],
  ['--help', 'Show help for the command.'],
];

/** Global options and exit codes: the tail of every overview, the exit codes in one line. */
export const formatCommonTail = (): string[] => [
  'Global options:',
  ...GLOBAL_LINES.map(([name, text]) => `  ${name}`.padEnd(16) + text),
  '',
  `Exit codes: ${EXIT_ROWS.map(([code, text]) => `${code} ${text.split(':')[0]}`).join(', ')}`,
];
