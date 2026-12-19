import { GLOBAL_OPTIONS, type CommandSpec, type OptionSpec } from './args';
import { EXIT } from '../../core/src/errors';

export const EXIT_ROWS: [number, string][] = [
  [EXIT.ok, 'success'],
  [EXIT.error, 'general error'],
  [EXIT.usage, 'wrong usage: unknown command or option, missing argument, or a question without a terminal'],
  [EXIT.notLoggedIn, 'not signed in'],
  [EXIT.conflict, 'conflict: a .rej file was written'],
  [EXIT.network, 'network or registry unreachable'],
];

export const formatOptionLine = (option: OptionSpec): string => {
  const value = option.kind === 'bool' ? '' : option.kind === 'maybe' ? ` [${option.value ?? 'value'}]` : ` <${option.value ?? 'value'}>`;
  return `  --${option.name}${value}`.padEnd(26) + option.description;
};

/** Global options and exit codes: the tail of every overview. */
export const formatCommonTail = (): string[] => [
  'Global options:',
  ...GLOBAL_OPTIONS.map(formatOptionLine),
  '',
  'Exit codes:',
  ...EXIT_ROWS.map(([code, text]) => `  ${code}  ${text}`),
];

/** The commands of one extension with their summaries; hidden ones are left out. */
export const formatCommandLines = (specs: CommandSpec[]): string[] =>
  specs.filter((spec) => !spec.hidden).map((spec) => `  ${spec.name.padEnd(14)}${spec.summary}`.trimEnd());

/** Help for one command: purpose, usage, every option, examples, exit codes. */
export function formatCommandHelp(spec: CommandSpec): string {
  const usage = [`genara ${spec.name}`, ...spec.positionals.map((slot) => (slot.required ? `<${slot.name}>` : `[${slot.name}${slot.list ? '...' : ''}]`)), '[options]'].join(' ');
  return [
    `genara ${spec.name}: ${spec.summary}`,
    '',
    spec.description,
    '',
    `Usage: ${usage}`,
    ...(spec.positionals.length > 0 ? ['', 'Arguments:', ...spec.positionals.map((slot) => `  ${slot.name}`.padEnd(26) + slot.description)] : []),
    '',
    'Options:',
    ...spec.options.map(formatOptionLine),
    ...GLOBAL_OPTIONS.map(formatOptionLine),
    '',
    'Examples:',
    ...spec.examples.map((example) => `  ${example}`),
    '',
    'Exit codes:',
    `  ${EXIT.ok}  success`,
    ...(spec.exits ?? []).map((line) => `  ${line}`),
    `  ${EXIT.error}  any other error (see the message and hint)`,
  ].join('\n');
}

/** The subcommands of a group word such as `plugin`, or undefined when the word is no group. */
export function formatGroupHelp(word: string, specs: CommandSpec[]): string | undefined {
  const members = specs.filter((spec) => !spec.hidden && spec.name.startsWith(`${word} `));
  if (members.length === 0) return undefined;
  return [`genara ${word}`, '', 'Commands:', ...formatCommandLines(members), '', `Run \`genara ${word} <command> --help\` for options and examples.`].join('\n');
}
