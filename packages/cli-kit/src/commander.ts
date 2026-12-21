import { CommanderError, type Command } from 'commander';
import { classifyError, CliError, EXIT, markCommandLine } from '../../core/src/errors';
import { applyOutputMode, reportError, type Flags } from './output';
import { printResult } from './results';
import { terminalWidth, wrapText } from './wrap';

// What the command line programs rendered by genara/commander share, called from their src/setup.ts: the global options,
// the flags the command code reads, and how a failure ends.

const GLOBAL_OPTIONS: [flags: string, description: string][] = [
  ['--json', 'print the result as JSON on stdout; errors become JSON on stderr'],
  ['--yes', 'accept every confirmation'],
  ['--quiet', 'print no progress lines'],
  ['--no-color', 'plain text without colour'],
];

// A REST client prints what the API answered: short by default, everything as YAML with --details (results.ts).
const DETAILS_OPTION: [string, string] = ['--details', 'print the whole answer as YAML instead of the short form'];

let current: Flags = {};
// The command whose parse failed: the hint of a usage error points at its help.
let failing: Command | undefined;

/** The global options of the running command. */
export const currentFlags = (): Flags => current;

/** Prints an answer of the API as the global options of the running command ask: short, --details or --json. */
export const printAnswer = (value: unknown): void => printResult(value, current);

/** Every command of a program, the program first. */
export const allCommands = (command: Command): Command[] => [command, ...command.commands.flatMap(allCommands)];

/** The global options as words again, for a command that hands its work to another program. */
export const globalWords = (flags: Flags = current): string[] =>
  (['json', 'yes', 'quiet', 'no-color'] as const).filter((name) => flags[name] === true).map((name) => `--${name}`);

/**
 * Gives every command the global options and makes commander throw instead of exiting, so `report` decides the exit
 * code. Before each action the options are read, the output mode is set and the run counts as a command line. A REST
 * client prints nothing but its result: `silence: false` keeps console.log, which it prints the result with.
 */
export function addGlobalOptions(program: Command, options: { silence?: boolean; details?: boolean } = {}): void {
  const globals = options.details ? [...GLOBAL_OPTIONS, DETAILS_OPTION] : GLOBAL_OPTIONS;
  for (const command of allCommands(program)) {
    for (const [flags, description] of globals) if (!command.options.some((option) => option.long === flags)) command.option(flags, description);
    // A usage error is reported like every other error (report): a code, a hint, JSON under --json.
    command
      .exitOverride((error) => {
        failing = command;
        throw error;
      })
      .showHelpAfterError(false)
      // The help and its text after (the description of the model) break at the terminal's width.
      .configureOutput({ outputError: () => undefined, writeOut: (text) => process.stdout.write(wrapText(text)) });
  }
  program.hook('preAction', (_program, action) => {
    const values = action.optsWithGlobals();
    current = { json: values.json === true, yes: values.yes === true, quiet: values.quiet === true, 'no-color': values.color === false, details: values.details === true };
    if (options.silence !== false) applyOutputMode(current);
    markCommandLine();
  });
}

const kebab = (key: string): string => key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

/** The flags the command code reads, from the args of a handler: each input under its name and its option word. */
export function flagsOf(args: object): Flags {
  const flags: Flags = { ...current };
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined) continue;
    flags[key] = value;
    flags[kebab(key)] = value;
  }
  return flags;
}

const USAGE_CODES: Record<string, string> = {
  'commander.unknownOption': 'unknown_option',
  'commander.unknownCommand': 'unknown_command',
  'commander.optionMissingArgument': 'missing_value',
  'commander.missingMandatoryOptionValue': 'missing_value',
};

/** The words that call a command, the program's name first: `genara services delete`. */
export function commandPath(command: Command): string {
  const words: string[] = [];
  for (let at: Command | null = command; at; at = at.parent) words.unshift(at.name());
  return words.join(' ');
}

/** A usage error of commander as ours: its message without the "error:", its "Did you mean" or the failing command's help as the hint. */
export function usageError(error: CommanderError, command = 'genara'): CliError {
  const [line = '', ...rest] = error.message.replace(/^error:\s*/, '').split('\n');
  const suggestion = rest.join(' ').match(/\((Did you mean [^)]*)\)/)?.[1];
  return new CliError(USAGE_CODES[error.code] ?? 'usage', line.trim(), suggestion ?? `See \`${command} --help\`.`);
}

/**
 * How a failed command ends: help and version are no failure, a usage error of commander and anything else become the
 * message and hint, or a JSON line under --json. A usage error comes before the options were read: --json is looked up.
 */
export function report(error: unknown): number {
  if (error instanceof CommanderError) {
    if (error.code === 'commander.helpDisplayed' || error.code === 'commander.version' || error.exitCode === 0) return EXIT.ok;
    const flags = { ...current, json: current.json === true || process.argv.includes('--json') };
    if (error.code === 'commander.missingMandatoryOptionValue' && failing) return reportMissingOptions(failing, flags);
    return reportError(usageError(error, failing ? commandPath(failing) : undefined), flags);
  }
  const code = reportError(classifyError(error), current);
  if (error instanceof OptionsError && !current.json) printOwnOptions(error.command);
  return code;
}

const GLOBAL_WORDS = new Set([...GLOBAL_OPTIONS, DETAILS_OPTION].map(([flags]) => flags.split(' ')[0]));

/** The options of a command itself, the global ones and --help left out. */
const ownOptions = (command: Command) => command.options.filter((option) => !option.hidden && option.long !== '--help' && !GLOBAL_WORDS.has(option.flags.split(' ')[0]!));

/**
 * The command's options as a list, the required ones marked, for the error of a command called without them: what
 * else it takes is in front of the person without a second call with --help.
 */
export function formatOwnOptions(command: Command): string {
  const options = ownOptions(command);
  const width = Math.max(0, ...options.map((option) => option.flags.length));
  return options.map((option) => `  ${option.flags.padEnd(width)}  ${option.description}${option.mandatory && command.getOptionValue(option.attributeName()) === undefined ? ' (required)' : ''}`).join('\n');
}

/** A usage error after which the command's options are listed. */
class OptionsError extends CliError {
  constructor(
    readonly command: Command,
    message: string,
  ) {
    super('usage', message, `${commandPath(command)} --<option> <value> …`);
  }
}

const printOwnOptions = (command: Command): void => {
  process.stderr.write(wrapText(`\nOptions of ${commandPath(command)}:\n${formatOwnOptions(command)}\n`, terminalWidth(process.stderr)));
};

/** All required options that are missing, not only the first commander stops at; then every option of the command. */
function reportMissingOptions(command: Command, flags: Flags): number {
  const missing = ownOptions(command).filter((option) => option.mandatory && command.getOptionValue(option.attributeName()) === undefined);
  const named = missing.map((option) => option.flags.split(' ')[0]!);
  const example = [commandPath(command), ...missing.map((option) => option.flags)].join(' ');
  const code = reportError(new CliError('missing_value', `${named.length === 1 ? 'required option' : 'required options'} ${named.join(', ')} not given`, `${example} …`), flags);
  if (!flags.json) printOwnOptions(command);
  return code;
}

/**
 * An update that names nothing to change is refused with the options it takes: PATCH with an empty body would only
 * print the entry again, which reads as if something had changed. --project says where, not what.
 */
export function refuseEmptyUpdates(program: Command): void {
  program.hook('preAction', (_program, action) => {
    if (action.name() !== 'update') return;
    const changes = ownOptions(action).filter((option) => option.long !== '--project');
    if (changes.length === 0 || changes.some((option) => action.getOptionValueSource(option.attributeName()) === 'cli')) return;
    throw new OptionsError(action, 'nothing to change: give at least one option');
  });
}

/** Leaves a command out of the help: one other programs call, not people. */
export function hideCommand(program: Command, words: string[]): void {
  let command: Command | undefined = program;
  for (const word of words) command = command?.commands.find((candidate) => candidate.name() === word);
  if (command) (command as unknown as { _hidden: boolean })._hidden = true;
}

/** A call of a rendered REST client: the path of the model with its parameters filled in. */
export type ApiRequest = { method: string; path: string; query?: Record<string, unknown>; body?: unknown };
export type ApiCall = (request: { method: string; segments: string[]; query?: Record<string, string>; body?: unknown }) => Promise<{ status: number; body: unknown }>;

/** The segments of the project API for a path of the model; the API knows its services by the model's names too. */
const segmentsOf = (path: string): string[] => path.split('/').filter(Boolean).map(decodeURIComponent);

const queryOf = (query: Record<string, unknown> | undefined): Record<string, string> | undefined => {
  const entries = Object.entries(query ?? {}).filter(([, value]) => value !== undefined && value !== null);
  return entries.length > 0 ? Object.fromEntries(entries.map(([key, value]) => [key, Array.isArray(value) ? value.join(',') : String(value)])) : undefined;
};

const CODES: Record<number, string> = { 400: 'usage', 401: 'not_logged_in', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 422: 'usage' };

/** A refused call as an error: the API's code and message, the status as its kind. */
export function refusal(request: ApiRequest, answer: { status: number; body: unknown }): CliError {
  const body = (answer.body ?? {}) as { code?: string; message?: string; error?: string; details?: { field?: string; code?: string }[] };
  const details = (body.details ?? []).map((detail) => [detail.field, detail.code].filter(Boolean).join(': ')).join('; ');
  const reason = [body.code, body.message ?? body.error, details].filter(Boolean).join(': ') || JSON.stringify(answer.body).slice(0, 300);
  return new CliError(CODES[answer.status] ?? 'error', `${request.method} ${request.path} answered ${answer.status}: ${reason}`);
}

type Page = { data: unknown[]; total: number; page: number; limit: number };
const isPage = (value: unknown): value is Page => {
  const page = value as Partial<Page> | null;
  return typeof page === 'object' && page !== null && Array.isArray(page.data) && [page.total, page.page, page.limit].every((item) => typeof item === 'number');
};
// A list longer than this many pages is cut; the answer's total still says how many there are.
const MAX_PAGES = 50;

/**
 * A transport for a rendered REST client over a call of the project API; a refused call throws. A list the API pages
 * comes whole: the client fetches the other pages, as gh and kubectl do, unless the command asked for a page itself.
 */
export const apiTransport =
  (call: ApiCall) =>
  async (request: ApiRequest): Promise<unknown> => {
    const query = queryOf(request.query);
    const fetchPage = async (extra?: Record<string, string>) => {
      const answer = await call({ method: request.method, segments: segmentsOf(request.path), query: extra ? { ...query, ...extra } : query, body: request.body });
      if (answer.status >= 400) throw refusal(request, answer);
      return answer.body;
    };
    const first = await fetchPage();
    if (request.method !== 'GET' || query?.page !== undefined || !isPage(first)) return first;
    const rows = [...first.data];
    for (let page = first.page + 1; rows.length < first.total && page <= MAX_PAGES && first.limit > 0; page += 1) {
      const next = await fetchPage({ page: String(page), limit: String(first.limit) });
      if (!isPage(next) || next.data.length === 0) break;
      rows.push(...next.data);
    }
    return { ...first, data: rows, page: 1, limit: rows.length };
  };

export const PROJECT_OPTION_HELP = 'the project: its id, slug or name; defaults to the project this folder is linked to';

/**
 * Every --project of the program takes the id, slug or name and defaults to the project the folder is linked to, as
 * .genara/project.json names it; its help says so.
 */
export function defaultProject(program: Command, projectId: string | undefined): void {
  for (const command of allCommands(program)) {
    const option = command.options.find((candidate) => candidate.long === '--project');
    if (!option) continue;
    option.description = PROJECT_OPTION_HELP;
    if (projectId) command.setOptionValueWithSource('project', projectId, 'default');
  }
}
