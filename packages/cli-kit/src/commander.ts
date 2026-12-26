import { CommanderError, Help, type Command, type Option } from 'commander';
import { explainRefusal } from './refusals';
import { classifyError, CliError, EXIT, markCommandLine } from '../../core/src/errors';
import { applyOutputMode, reportError, type Flags } from './output';
import { printResult } from './results';
import { expandField, expandResponse } from './short-forms';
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
  endQuietlyOnClosedPipe();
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
      // A required option says so in the help, as the error for a missing one does.
      .configureHelp({ ...command.configureHelp(), optionDescription: (option) => describeOption(option) })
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

/**
 * `genara … | head` closes the pipe before the output is through: that is the reader's choice, not a failure, so the
 * command ends at once and without a stack trace, as the classic tools do.
 */
export function endQuietlyOnClosedPipe(stream: NodeJS.WriteStream = process.stdout, exit: (code: number) => void = (code) => process.exit(code)): void {
  if (stream.listeners('error').some((listener) => (listener as { closedPipe?: true }).closedPipe)) return;
  const listener = Object.assign((error: NodeJS.ErrnoException) => {
    if (error.code === 'EPIPE') return exit(0);
    throw error;
  }, { closedPipe: true as const });
  stream.on('error', listener);
}

const defaultHelp = new Help();

// Required options a command checks before its action instead of commander, so the error can list what they may name.
const checkedBeforeAction = new WeakSet<Option>();

/**
 * Makes a required option one the command checks itself, right before its action: then the project is known, and a
 * missing value throws what `explain` builds, such as the entries the option can name. The help still says required.
 */
export function requireBeforeAction(program: Command, long: string, explain: (command: Command) => Promise<CliError>): void {
  const commands = new Set<Command>();
  for (const command of allCommands(program)) {
    const option = command.options.find((candidate) => candidate.long === long && candidate.mandatory);
    if (!option) continue;
    option.makeOptionMandatory(false);
    checkedBeforeAction.add(option);
    commands.add(command);
  }
  program.hook('preAction', async (_program, action) => {
    const option = action.options.find((candidate) => candidate.long === long);
    if (commands.has(action) && option && action.getOptionValue(option.attributeName()) === undefined) throw await explain(action);
  });
}

const SHORT_HELP: Record<string, string> = {
  '--fields': "the fields, each as name:TYPE: item:STRING, 'tags:STRING[]?' (a list, optional), 'title:STRING min=1 max=100', 'email:STRING format=email'; types: STRING, INTEGER, DOUBLE, BOOLEAN, DATE or a data type; --field once per field",
  '--columns': "the columns, each as name:type: 'id:uuid pk', 'email:text unique', 'note:text?' (nullable), 'book_id:uuid ref=books' (a foreign key)",
  '--response-data-types': "the answers, each as status and data type: '201 Book', '200 Book[]' (a list), 204",
};

/** An option's line in the help: commander's text, with "required" for an option the command cannot run without. */
export const describeOption = (option: Option): string => {
  // Names are looked up where an id is asked for (names.ts), so the help says so.
  const text = defaultHelp.optionDescription(option).replace(/^(ids?) of the (services?|data types?|databases?|enums?|events?|rule sets?|flows?|functions?|actors?|workloads?)\b/, (_match, ids: string, what: string) => `${ids} or ${ids === 'ids' ? 'names' : 'name'} of the ${what}`);
  // These take a short form too (acceptShortFields); it comes first, since it is the one to write by hand.
  const short = SHORT_HELP[option.long ?? ''];
  if (short) return `${option.mandatory ? 'required: ' : ''}${short}; or ${text.replace(/^the \w+( \w+)*, /, '')}`;
  // --project falls back to the project of the folder; its own text says so.
  return (option.mandatory || checkedBeforeAction.has(option)) && option.long !== '--project' ? (text ? `required: ${text}` : 'required') : text;
};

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

// What earlier versions called it, and the word it has now.
const RENAMED: Record<string, string> = {
  workflows: '`genara model flows`',
  processes: '`genara model functions`',
  'access-control': '`genara model connect <caller> <callee>`',
  link: '`genara model connect <caller> <callee>`',
  unlink: '`genara model disconnect <caller> <callee>`',
  create: '`genara model add <kind> <name> …`',
  set: '`genara model add <kind> <name> …`, which changes what is there',
  list: '`genara model show`',
};

/** A usage error of commander as ours: its message without the "error:", its "Did you mean" or the failing command's help as the hint. */
export function usageError(error: CommanderError, command = 'genara'): CliError {
  const [line = '', ...rest] = error.message.replace(/^error:\s*/, '').split('\n');
  const suggestion = rest.join(' ').match(/\((Did you mean [^)]*)\)/)?.[1];
  const unknown = /^unknown command '([^']+)'/.exec(line)?.[1];
  const renamed = unknown === undefined ? undefined : RENAMED[unknown];
  return new CliError(USAGE_CODES[error.code] ?? 'usage', line.trim(), (renamed && `Now: ${renamed}.`) ?? suggestion ?? `See \`${command} --help\`.`);
}

/**
 * How a failed command ends: help and version are no failure, a usage error of commander and anything else become the
 * message and hint, or a JSON line under --json. A usage error comes before the options were read: --json is looked up.
 */
export function report(error: unknown): number {
  if (error instanceof CommanderError) {
    if (error.code === 'commander.helpDisplayed' || error.code === 'commander.version' || error.exitCode === 0) return EXIT.ok;
    // A group without its verb (`genara model`) has shown its help already; that is the whole answer.
    if (error.code === 'commander.help') return EXIT.usage;
    const flags = { ...current, json: current.json === true || process.argv.includes('--json') };
    if (error.code === 'commander.missingMandatoryOptionValue' && failing) {
      // A mistyped option (--nme) is the cause of the missing one (--name): it is named first.
      const unknown = unknownOptionOf(failing, process.argv);
      if (unknown) return reportError(unknown, flags);
      return reportMissingOptions(failing, flags);
    }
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

const distance = (a: string, b: string): number => {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length]!;
};

/** The first option word of the command line the command does not know, with the closest one it does as the hint. */
export function unknownOptionOf(command: Command, argv: string[]): CliError | null {
  const known = new Set<string>(['--help', '-h']);
  for (let at: Command | null = command; at; at = at.parent) {
    for (const option of at.options) {
      if (option.long) known.add(option.long);
      if (option.short) known.add(option.short);
      if (option.negate && option.long) known.add(option.long);
    }
  }
  const word = argv.map((arg) => arg.split('=')[0]!).find((arg) => arg.startsWith('-') && arg !== '-' && arg !== '--' && !known.has(arg));
  if (!word) return null;
  const longs = [...known].filter((option) => option.startsWith('--'));
  const best = longs.map((option) => ({ option, cost: distance(word, option) })).sort((a, b) => a.cost - b.cost)[0];
  const near = best && best.cost <= Math.max(2, Math.floor(word.length / 3)) ? best.option : undefined;
  return new CliError('unknown_option', `unknown option ${word}`, near ? `Did you mean ${near}?` : `See \`${commandPath(command)} --help\`.`);
}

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
  const body = (answer.body ?? {}) as { code?: string; message?: string; error?: string; details?: { field?: string; code?: string; params?: { reason?: unknown } }[] };
  // Each failing field with why: its own code unless that only repeats the answer's code, and the API's reason.
  const describe = (detail: { code?: string; params?: { reason?: unknown } }): string | undefined => {
    const code = detail.code !== body.code ? detail.code : undefined;
    const reason = typeof detail.params?.reason === 'string' ? detail.params.reason : undefined;
    return code && reason ? `${code} (${reason})` : (reason ?? code);
  };
  const details = (body.details ?? []).map((detail) => [detail.field, describe(detail)].filter(Boolean).join(': ')).join('; ');
  const reason = [body.code, body.message ?? body.error, details].filter(Boolean).join(': ') || JSON.stringify(answer.body).slice(0, 300);
  const explained = explainRefusal({ method: request.method, path: request.path, status: answer.status, body, sent: request.body });
  // A sentence and the next step where the code is known; the API's answer stays in parentheses for scripts and a search.
  if (explained) return new CliError(CODES[answer.status] ?? 'error', `${explained.message} (${answer.status} ${reason})`, explained.hint, { body: answer.body });
  return new CliError(CODES[answer.status] ?? 'error', `${request.method} ${request.path} answered ${answer.status}: ${reason}`, undefined, { body: answer.body });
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
 * .genara/project.json names it. There the help leaves it out: nobody has to give it.
 */
export function defaultProject(program: Command, projectId: string | undefined): void {
  for (const command of allCommands(program)) {
    const option = command.options.find((candidate) => candidate.long === '--project');
    if (!option) continue;
    option.description = PROJECT_OPTION_HELP;
    if (!projectId) continue;
    command.setOptionValueWithSource('project', projectId, 'default');
    option.hideHelp();
  }
}

const PLUGIN_REF = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/i;

/** The command the words name, and the index of the first word after its name. */
function leafOf(program: Command, argv: string[]): { command: Command; at: number } {
  let command = program;
  let at = 0;
  for (let index = 0; index < argv.length; index++) {
    const next = command.commands.find((sub) => sub.name() === argv[index] || sub.aliases().includes(argv[index]!));
    if (!next) continue;
    command = next;
    at = index + 1;
  }
  return { command, at };
}

/**
 * Plugins are shown as namespace/name (genara/nestjs), and a command that takes <namespace> <name> accepts that form too:
 * the first positional word with one slash becomes the two arguments. Values of options that take one are left alone.
 */
export function splitPluginRefs(program: Command, argv: string[]): string[] {
  const { command, at } = leafOf(program, argv);
  const names = command.registeredArguments.map((argument) => argument.name());
  if (names[0] !== 'namespace' || names[1] !== 'name') return argv;
  for (let index = at; index < argv.length; index++) {
    const word = argv[index]!;
    if (word.startsWith('-')) {
      const option = command.options.find((candidate) => candidate.long === word || candidate.short === word);
      if (option && (option.required || option.optional)) index++;
      continue;
    }
    if (!PLUGIN_REF.test(word)) return argv;
    const [namespace, name] = word.split('/') as [string, string];
    return [...argv.slice(0, index), namespace, name, ...argv.slice(index + 1)];
  }
  return argv;
}

// What a value that is no JSON means for an option: a line in the short form (short-forms.ts). Columns stay a line until
// the call, where the other tables are known.
const SHORT_OPTIONS: Record<string, (value: string) => unknown> = { '--fields': expandField, '--columns': (value) => value, '--response-data-types': expandResponse };

/** A value that is meant as JSON: an object, a list or a file. */
const isJson = (value: string): boolean => /^\s*[{[@]/.test(value);

/**
 * Every --fields, --columns and --response-data-types of the program takes its short form as well as JSON
 * (`--fields item:STRING 'tags:STRING[]?'`), and --field is --fields, one field at a time.
 */
export function acceptShortFields(program: Command): void {
  for (const command of allCommands(program)) {
    for (const option of command.options) {
      const expand = SHORT_OPTIONS[option.long ?? ''];
      const parse = option.parseArg;
      if (!expand || !parse) continue;
      option.parseArg = <T>(value: string, previous: T): T => parse(isJson(value) ? value : JSON.stringify(expand(value)), previous);
    }
  }
  const parse = program.parseAsync.bind(program);
  program.parseAsync = (argv, options) => parse(argv === undefined ? argv : argv.map((word) => (word === '--field' ? '--fields' : word.startsWith('--field=') ? `--fields=${word.slice(8)}` : word)), options);
}

/** The first positional word after the command the words name, as the value of an option: `model search order` is `--q order`. */
export function wordAsOption(program: Command, argv: string[], words: string[], flag: string): string[] {
  const { command, at } = leafOf(program, argv);
  let named: Command | null = program;
  for (const word of words) named = named?.commands.find((sub) => sub.name() === word) ?? null;
  if (!named || command !== named || argv.includes(flag)) return argv;
  for (let index = at; index < argv.length; index++) {
    const word = argv[index]!;
    if (word === '--') return argv;
    if (word.startsWith('-')) {
      const option = command.options.find((candidate) => candidate.long === word || candidate.short === word);
      if (option && (option.required || option.optional)) index++;
      continue;
    }
    return [...argv.slice(0, index), flag, word, ...argv.slice(index + 1)];
  }
  return argv;
}

/** Lets the command the words name take the value of an option as its first word, and says so in its usage line. */
export function acceptWordAs(program: Command, words: string[], flag: string, label: string): void {
  let command: Command | undefined = program;
  for (const word of words) command = command?.commands.find((sub) => sub.name() === word);
  command?.usage(`[options] [${label}]`);
  const parse = program.parseAsync.bind(program);
  program.parseAsync = (argv, options) => parse(argv === undefined ? argv : wordAsOption(program, [...argv], words, flag), options);
}

/** The words with `alias` spelled as `long` where the command they call has `long` and no `alias` of its own. */
export function renameOptionWord(program: Command, argv: string[], alias: string, long: string): string[] {
  const { command, at } = leafOf(program, argv);
  if (!command.options.some((option) => option.long === long) || command.options.some((option) => option.long === alias)) return argv;
  const words = [...argv];
  for (let index = at; index < words.length; index++) {
    const word = words[index]!;
    if (word === '--') break;
    if (word === alias) words[index] = long;
    else if (word.startsWith(`${alias}=`)) words[index] = `${long}${word.slice(alias.length)}`;
    else if (word.startsWith('-')) {
      const option = command.options.find((candidate) => candidate.long === word || candidate.short === word);
      if (option && (option.required || option.optional)) index++;
    }
  }
  return words;
}

/** Lets every command with the option `long` still take its old spelling `alias` (`--service-id` for `--service`), unlisted in help. */
export function acceptOptionAlias(program: Command, alias: string, long: string): void {
  const parse = program.parseAsync.bind(program);
  program.parseAsync = (argv, options) => parse(argv === undefined ? argv : renameOptionWord(program, [...argv], alias, long), options);
}

/** The first option of the words that takes a value but is followed by another option of the command instead of one. */
export function findOptionWithoutValue(program: Command, argv: string[]): { option: string; next: string } | null {
  const { command, at } = leafOf(program, argv);
  const known = (word: string) => command.options.find((option) => option.long === word.split('=')[0] || option.short === word);
  for (let index = at; index < argv.length; index++) {
    const word = argv[index]!;
    if (word === '--') return null;
    const option = known(word);
    if (!option || word.includes('=') || !(option.required || option.optional)) continue;
    const next = argv[index + 1];
    if (next !== undefined && known(next)) return option.required ? { option: option.long ?? word, next } : null;
    index++;
  }
  return null;
}

/** Refuses `--version --elements …`: an option that needs a value would otherwise take the next option word as it. */
export function refuseOptionAsValue(program: Command): void {
  const parse = program.parseAsync.bind(program);
  program.parseAsync = (argv, options) => {
    const missing = argv === undefined ? null : findOptionWithoutValue(program, [...argv]);
    if (missing) return Promise.reject(new CliError('missing_value', `option ${missing.option} needs a value, and ${missing.next} is the next option`, `Give it one: ${missing.option} <value>, or leave ${missing.option} out.`));
    return parse(argv, options);
  };
}

/** Lets every command of the program take a plugin as namespace/name, as the program shows it. */
export function acceptPluginRefs(program: Command): void {
  const parse = program.parseAsync.bind(program);
  program.parseAsync = (argv, options) => parse(argv === undefined ? argv : splitPluginRefs(program, [...argv]), options);
}
