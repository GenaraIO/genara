import { CliError } from './errors';

export type OptionKind = 'bool' | 'string' | 'list' | 'maybe';

/** `bool` takes no value, `string` one, `list` many (repeat or comma), `maybe` an optional one. */
export type OptionSpec = { name: string; kind: OptionKind; value?: string; description: string };

/** A positional argument is stored under `field`, so services read it like an option. */
export type PositionalSpec = { name: string; field: string; required?: boolean; list?: boolean; description: string };

export type CommandSpec = {
  name: string;
  summary: string;
  description: string;
  positionals: PositionalSpec[];
  options: OptionSpec[];
  examples: string[];
  /** Exit codes beyond the common ones that this command can end with. */
  exits?: string[];
  /** Options the spec does not name are kept as given (`tool`, whose fields come from the tool's schema). */
  passthrough?: boolean;
};

export type FlagValue = string | boolean | string[];

export type Invocation = { kind: 'help'; topic: string | null } | { kind: 'serve' | 'command'; command: string; flags: Record<string, FlagValue> };

export const GLOBAL_OPTIONS: OptionSpec[] = [
  { name: 'json', kind: 'bool', description: 'Print the result as JSON on stdout; errors become JSON on stderr.' },
  { name: 'yes', kind: 'bool', description: 'Accept every confirmation.' },
  { name: 'quiet', kind: 'bool', description: 'Print no progress lines.' },
  { name: 'no-color', kind: 'bool', description: 'Plain text without colour.' },
  { name: 'help', kind: 'bool', description: 'Show help for the command.' },
];

/** Edit distance between two words, counting a swap of neighbours as one step; small values mean a typo. */
export function measureDistance(first: string, second: string): number {
  const table: number[][] = Array.from({ length: first.length + 1 }, (_, row) => [row, ...Array<number>(second.length).fill(0)]);
  for (let column = 1; column <= second.length; column += 1) table[0]![column] = column;
  for (let row = 1; row <= first.length; row += 1) {
    for (let column = 1; column <= second.length; column += 1) {
      const same = first[row - 1] === second[column - 1];
      let best = Math.min(table[row - 1]![column]! + 1, table[row]![column - 1]! + 1, table[row - 1]![column - 1]! + (same ? 0 : 1));
      if (row > 1 && column > 1 && first[row - 1] === second[column - 2] && first[row - 2] === second[column - 1]) best = Math.min(best, table[row - 2]![column - 2]! + 1);
      table[row]![column] = best;
    }
  }
  return table[first.length]![second.length]!;
}

/** The candidate closest to the word, or undefined when none is near enough to be a typo. */
export function findClosest(word: string, candidates: string[]): string | undefined {
  const scored = candidates.map((candidate) => ({ candidate, distance: candidate.startsWith(word) && word.length >= 2 ? 0 : measureDistance(word, candidate) }));
  const best = scored.sort((left, right) => left.distance - right.distance)[0];
  return best && best.distance <= Math.max(2, Math.floor(word.length / 3)) ? best.candidate : undefined;
}

const isOption = (word: string): boolean => word.startsWith('-') && word !== '-';

// A long option with an optional =value: --name, --name=value. The name keeps letters, digits and dashes.
const LONG_OPTION = /^--([A-Za-z][A-Za-z0-9-]*)(?:=(.*))?$/s;

/** Reads the option words after the command into flags, rejecting unknown names and missing values. */
export function parseOptions(words: string[], spec: CommandSpec): { flags: Record<string, FlagValue>; positionals: string[] } {
  const known = new Map([...spec.options, ...GLOBAL_OPTIONS].map((option) => [option.name, option]));
  const flags: Record<string, FlagValue> = {};
  const positionals: string[] = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]!;
    if (word === '--') {
      positionals.push(...words.slice(index + 1));
      break;
    }
    if (word === '-h') {
      flags.help = true;
      continue;
    }
    if (!isOption(word)) {
      positionals.push(word);
      continue;
    }
    const match = LONG_OPTION.exec(word);
    const option = match ? known.get(match[1]!) : undefined;
    if (match && !option && spec.passthrough) {
      const next = words[index + 1];
      const takesNext = match[2] === undefined && next !== undefined && !isOption(next);
      flags[match[1]!] = match[2] ?? (takesNext ? next : true);
      if (takesNext) index += 1;
      continue;
    }
    if (!match || !option) {
      const name = match?.[1] ?? word;
      const near = findClosest(name, [...known.keys()]);
      throw new CliError('unknown_option', `unknown option ${word}`, near ? `Did you mean --${near}? See \`genara ${spec.name} --help\`.` : `See \`genara ${spec.name} --help\`.`);
    }
    const inline = match[2];
    const next = words[index + 1];
    if (option.kind === 'bool') {
      if (inline !== undefined && inline !== 'true' && inline !== 'false') throw new CliError('usage', `--${option.name} takes no value, got "${inline}"`);
      flags[option.name] = inline !== 'false';
      continue;
    }
    const takesNext = inline === undefined && next !== undefined && (option.kind === 'maybe' ? !isOption(next) : !next.startsWith('--'));
    const value = inline ?? (takesNext ? next : undefined);
    if (takesNext) index += 1;
    if (value === undefined) {
      if (option.kind === 'maybe') {
        flags[option.name] = true;
        continue;
      }
      throw new CliError('missing_value', `--${option.name} needs a value`, `Use --${option.name} <${option.value ?? 'value'}>.`);
    }
    if (option.kind === 'list') {
      const before = flags[option.name];
      flags[option.name] = [...(Array.isArray(before) ? before : []), ...value.split(',').map((entry) => entry.trim()).filter(Boolean)];
    } else flags[option.name] = value;
  }
  return { flags, positionals };
}

/** Stores the positional words under their field names; too few or too many is a usage error. */
export function assignPositionals(positionals: string[], spec: CommandSpec, flags: Record<string, FlagValue>): void {
  let used = 0;
  for (const slot of spec.positionals) {
    if (slot.list) {
      if (used < positionals.length) flags[slot.field] = positionals.slice(used);
      used = positionals.length;
      continue;
    }
    const word = positionals[used];
    if (word === undefined) {
      if (slot.required && flags[slot.field] === undefined) {
        throw new CliError('usage', `${spec.name} needs <${slot.name}>`, `See \`genara ${spec.name} --help\`.`);
      }
      continue;
    }
    flags[slot.field] = word;
    used += 1;
  }
  if (used < positionals.length) throw new CliError('usage', `unexpected argument "${positionals[used]}"`, `See \`genara ${spec.name} --help\`.`);
}

/** Finds the command a word list starts with, trying two words ("plugin pack") before one; the rest are its arguments. */
export function matchCommand(words: string[], names: string[]): { name: string; rest: string[] } | null {
  const lead = words.findIndex(isOption);
  const head = lead === -1 ? words : words.slice(0, lead);
  for (const length of [2, 1]) {
    const name = head.slice(0, length).join(' ');
    if (head.length >= length && names.includes(name)) return { name, rest: words.slice(length) };
  }
  return null;
}

/**
 * Turns argv into help, or one command with its flags. Unknown commands and options,
 * missing values and surplus arguments are CliErrors with a hint.
 */
export function parseInvocation(input: string[], specs: CommandSpec[], names: string[]): Invocation {
  // Global flags before the command (`genara --json link`) move behind it.
  const lead = input.findIndex((word) => !GLOBAL_OPTIONS.some((option) => option.kind === 'bool' && word === `--${option.name}`));
  if (lead === -1) return { kind: 'help', topic: null };
  const argv = lead === 0 ? input : [...input.slice(lead), ...input.slice(0, lead)];
  if (argv.length === 0) return { kind: 'help', topic: null };
  if (argv[0] === 'help') return { kind: 'help', topic: argv.slice(1).join(' ') || null };
  if (argv[0] === '--help' || argv[0] === '-h') return { kind: 'help', topic: null };
  const matched = matchCommand(argv, names);
  if (!matched) {
    const word = argv.find((entry) => !isOption(entry)) ?? argv[0]!;
    const groups = new Set(names.filter((name) => name.includes(' ')).map((name) => name.split(' ')[0]));
    if (groups.has(word)) {
      const subs = names.filter((name) => name.startsWith(`${word} `)).map((name) => name.slice(word.length + 1));
      throw new CliError('usage', `${word} needs a subcommand: ${subs.join(', ')}`, `Try \`genara help ${word} ${subs[0]}\`.`);
    }
    const near = findClosest(word, names.map((name) => name.split(' ')[0]!));
    throw new CliError('unknown_command', `unknown command "${word}"`, near ? `Did you mean \`${near}\`? Run \`genara help\` for all commands.` : 'Run `genara help` for all commands.');
  }
  const spec = specs.find((entry) => entry.name === matched.name) ?? { name: matched.name, summary: '', description: '', positionals: [], options: [], examples: [] };
  const { flags, positionals } = parseOptions(matched.rest, spec);
  // A passthrough command answers --help itself: `tool create_service --help` is help for that tool.
  if (flags.help === true && !spec.passthrough) return { kind: 'help', topic: matched.name };
  assignPositionals(positionals, spec, flags);
  return { kind: matched.name === 'serve' ? 'serve' : 'command', command: matched.name, flags };
}
