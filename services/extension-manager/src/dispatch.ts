#!/usr/bin/env node
import { classifyError, CliError } from '../../../packages/core/src/errors';
import { findClosest } from '../../../packages/cli-kit/src/args';
import { runInherited } from '../../../packages/cli-kit/src/child';
import { findExtensions, resolveExtension, type FoundExtension } from '../../../packages/cli-kit/src/discovery';
import { formatCommonTail } from '../../../packages/cli-kit/src/help';
import { wrapText } from '../../../packages/cli-kit/src/wrap';
import { applyOutputMode, printOutput, reportError, type Flags } from '../../../packages/cli-kit/src/output';
import { CATALOG, findCatalogEntry, type CatalogEntry } from './catalog';
import { changeExtensions, resolvePackages, type InstallAction, type Runner } from './install';
import { askYesNo } from '../../../packages/cli-kit/src/flags';

// The core `genara`: it knows no commands of its own beyond help and `extension list`. Every other word runs the
// extension that answers it, an executable genara-<word> on the PATH, as kubectl runs kubectl-<name>.

const HELP_WORDS = new Set(['help', '--help', '-h']);

const readGlobalFlags = (argv: string[]): Flags => ({ json: argv.includes('--json'), quiet: argv.includes('--quiet') || argv.includes('-q'), 'no-color': argv.includes('--no-color') });

const BUILT_IN: [string, string][] = [
  ['help [command]', 'this overview, or the help of one command'],
  ['extension list [--all]', 'the installed extensions and where they are; --all adds the official ones not installed'],
  ['extension install <name...>', 'install extensions (npm, or bun when genara came with bun)'],
  ['extension uninstall <name...>', 'remove them'],
  ['extension upgrade [name...]', 'move them to the latest version; without names every official one installed'],
];

const installLine = (entry: CatalogEntry): string => `genara extension install ${entry.name}`;

/** The overview: the installed extensions by package with their words, then the official ones not installed. */
export function formatOverview(extensions: Map<string, FoundExtension>): string {
  const byPackage = new Map<string, { summary?: string; words: string[] }>();
  for (const extension of extensions.values()) {
    const key = extension.package ?? extension.location;
    const entry = byPackage.get(key) ?? { summary: extension.summary, words: [] };
    entry.words.push(extension.word);
    byPackage.set(key, entry);
  }
  const missing = CATALOG.filter((entry) => !byPackage.has(entry.package));
  return [
    'The Genara command line. Every command comes from an extension.',
    '',
    'Usage: genara <command> [options]',
    '',
    byPackage.size > 0 ? 'Installed extensions:' : 'No extension is installed.',
    ...[...byPackage].flatMap(([pkg, entry]) => [`  ${pkg}`, ...(entry.summary ? [`    ${entry.summary}`] : []), `    commands: ${entry.words.join(', ')}`]),
    '',
    ...(missing.length > 0 ? ['Not installed:', ...missing.flatMap((entry) => [`  ${entry.name}`, `    ${entry.summary}`, `    ${installLine(entry)}`]), ''] : []),
    'Built in:',
    ...BUILT_IN.map(([words, text]) => `  ${words.padEnd(31)}${text}`),
    '',
    ...formatCommonTail(),
    '',
    'Run `genara <command> --help` for the options and examples of one command.',
  ].join('\n');
}

function listExtensions(flags: Flags, extensions: Map<string, FoundExtension>, all: boolean): void {
  const installed = new Set([...extensions.values()].map((extension) => extension.package));
  const rows = [
    ...[...extensions.values()].map((extension) => ({ word: extension.word, package: extension.package ?? null, location: extension.location })),
    ...(all ? CATALOG.filter((entry) => !installed.has(entry.package)).flatMap((entry) => entry.words.map((word) => ({ word, package: entry.package, location: 'not installed' }))) : []),
  ];
  printOutput(flags, rows, rows.length === 0 ? ['no extensions installed; `genara help` lists the official ones'] : rows.map((row) => `${row.word.padEnd(16)}${(row.package ?? '-').padEnd(28)}${row.location}`), { data: true });
}

// No extension answers the words: name the package that would, or the closest word.
function buildUnknownError(word: string, extensions: Map<string, FoundExtension>): CliError {
  const entry = findCatalogEntry(word);
  if (entry) return new CliError('unknown_command', `"${word}" comes with the extension ${entry.package}, which is not installed`, `Install it: ${installLine(entry)}`);
  const closest = findClosest(word, [...new Set([...extensions.keys(), ...CATALOG.flatMap((candidate) => candidate.words), 'help', 'extension'])]);
  return new CliError('unknown_command', `unknown command "${word}"`, closest ? `Did you mean \`genara ${closest}\`? Run \`genara help\` for all commands.` : 'Run `genara help` for all commands.');
}

/** Starts the extension with this terminal; signals reach it, its exit code is ours. */
const runFound = (extension: FoundExtension, words: string[]): Promise<number> => runInherited([...extension.command, ...words], { forwardSignals: true });

export type MainOptions = {
  /** Runs the package manager; a test passes a fake. */
  run?: Runner;
  /** Asks a yes/no question in the terminal; undefined when there is none to ask in. */
  ask?: (question: string) => Promise<boolean>;
};

const canAsk = (flags: Flags): boolean => Boolean(process.stdin.isTTY && process.stdout.isTTY) && flags.json !== true;

export async function main(argv: string[], extensions: Map<string, FoundExtension> = findExtensions(), options: MainOptions = {}): Promise<number> {
  const flags = readGlobalFlags(argv);
  try {
    const words = argv.filter((word) => !word.startsWith('-'));
    // `genara`, `genara help`, `genara --help`: the overview. `genara help <command>`: that command's own help.
    if (argv.length === 0 || (HELP_WORDS.has(argv[0]!) && words.filter((word) => word !== 'help').length === 0)) {
      console.log(wrapText(formatOverview(extensions)));
      return 0;
    }
    if (argv[0] === 'help') {
      const topic = argv.slice(1).filter((word) => !word.startsWith('-'));
      if (topic[0] === 'extension') {
        console.log(wrapText('genara extension list [--all]        the installed extensions, their packages and where they were found\ngenara extension install <name...>   install extensions: ' + CATALOG.map((entry) => entry.name).join(', ') + ', or an npm package\ngenara extension uninstall <name...> remove them\ngenara extension upgrade [name...]   the latest versions; without names every official one installed\n\nExtensions are executables genara-<word> on the PATH. They are installed with npm, or with bun when genara came with bun;\nGENARA_PACKAGE_MANAGER=npm|bun decides instead.'));
        return 0;
      }
      const found = resolveExtension(topic, extensions);
      if (!found) throw buildUnknownError(topic[0]!, extensions);
      return await runFound(found.extension, [...found.rest, '--help']);
    }
    if (words[0] === 'extension' && argv[0] === 'extension') {
      const action = words[1];
      applyOutputMode(flags);
      if (action === 'list') {
        listExtensions(flags, extensions, argv.includes('--all'));
        return 0;
      }
      if (action === 'install' || action === 'uninstall' || action === 'upgrade') {
        const names = words.slice(2);
        // Upgrade without names: every official extension that is installed.
        const installed = [...new Set([...extensions.values()].flatMap((extension) => (CATALOG.some((entry) => entry.package === extension.package) ? [extension.package!] : [])))];
        const packages = action === 'upgrade' && names.length === 0 ? installed : resolvePackages(names);
        if (packages.length === 0) throw new CliError('usage', 'no official extension is installed to upgrade', 'Name the extensions: `genara extension upgrade <name>`.');
        await changeExtensions(action as InstallAction, packages, { run: options.run });
        return 0;
      }
      throw new CliError('unknown_command', `unknown command "extension ${action ?? ''}"`.trim(), 'One of: extension list, install, uninstall, upgrade.');
    }
    const found = resolveExtension(argv, extensions);
    if (!found) {
      const word = argv[0]!.startsWith('-') ? argv[0]! : (words[0] ?? argv[0]!);
      const entry = findCatalogEntry(word);
      // In a terminal the missing extension is offered for installation, then the command runs; never without asking.
      const ask = options.ask ?? (canAsk(flags) ? askYesNo : undefined);
      if (entry && ask && (await ask(`"${word}" comes with ${entry.package}, which is not installed. Install it now? [y/N] `))) {
        await changeExtensions('install', [entry.package], { run: options.run });
        const again = resolveExtension(argv, findExtensions());
        if (!again) throw new CliError('error', `${entry.package} is installed, but genara-${word} is not on the PATH`, 'Check where the package manager puts its global executables.');
        return await runFound(again.extension, again.rest);
      }
      throw buildUnknownError(word, extensions);
    }
    return await runFound(found.extension, found.rest);
  } catch (error) {
    return reportError(classifyError(error), flags);
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
