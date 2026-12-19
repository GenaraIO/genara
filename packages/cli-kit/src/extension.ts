import { classifyError, CliError, markCommandLine } from '../../core/src/errors';
import { matchCommand, parseInvocation, type CommandSpec } from './args';
import { formatCommandHelp, formatGroupHelp } from './help';
import { applyOutputMode, reportError, type Flags } from './output';

/** One command of an extension: its help entry and what runs it. */
export type ExtensionCommand = { spec: CommandSpec; run: (flags: Flags) => Promise<void> };

/**
 * A program the core `genara` runs for some command words, as kubectl runs `kubectl-<name>`:
 * each word is an executable `genara-<word>` on the PATH, installed by the extension's npm package.
 */
export type Extension = {
  /** The npm package that ships it, for install hints. */
  package: string;
  summary: string;
  commands: ExtensionCommand[];
  /** Help for a topic that is no command, such as a resource noun; undefined when it knows none. */
  helpTopic?: (topic: string) => string | undefined;
};

/** The command words an extension answers: the first word of each visible command. */
export const listWords = (extension: Extension): string[] => [...new Set(extension.commands.filter((command) => !command.spec.hidden).map((command) => command.spec.name.split(' ')[0]!))];

// `genara help <topic>` arrives here as `<topic> --help`: a command, a group word, or a topic of the extension.
function findHelp(extension: Extension, topic: string): string | undefined {
  const specs = extension.commands.map((command) => command.spec);
  const spec = specs.find((entry) => entry.name === topic);
  if (spec) return formatCommandHelp(spec);
  return extension.helpTopic?.(topic) ?? formatGroupHelp(topic, specs);
}

const isHelpWord = (word: string): boolean => word === '--help' || word === '-h';

/**
 * Runs one invocation of an extension: argv starts with the command word (`login --pat x`, `plugin dev .`).
 * Errors become the message and hint, or a JSON line under --json, and set the exit code.
 */
export async function runExtension(extension: Extension, argv: string[]): Promise<void> {
  let flags: Flags = { json: argv.includes('--json') };
  try {
    const specs = extension.commands.map((command) => command.spec);
    const names = specs.map((spec) => spec.name);
    // A topic with --help that names no single command (`plugin --help`, `services --help`) is a group or a topic.
    if (argv.some(isHelpWord) && !matchCommand(argv, names)) {
      const topic = argv.filter((word) => !word.startsWith('-')).join(' ');
      const text = findHelp(extension, topic);
      if (text === undefined) throw new CliError('unknown_command', `no help for "${topic}"`, 'Run `genara help` for all commands.');
      console.log(text);
      return;
    }
    const invocation = parseInvocation(argv, specs, names);
    if (invocation.kind === 'help') {
      const text = invocation.topic === null ? undefined : findHelp(extension, invocation.topic);
      if (text === undefined) throw new CliError('unknown_command', `no help for "${invocation.topic ?? ''}"`, 'Run `genara help` for all commands.');
      console.log(text);
      return;
    }
    flags = invocation.flags;
    applyOutputMode(flags);
    markCommandLine();
    await extension.commands.find((command) => command.spec.name === invocation.command)!.run(flags);
  } catch (error) {
    process.exitCode = reportError(classifyError(error), flags);
  }
}
