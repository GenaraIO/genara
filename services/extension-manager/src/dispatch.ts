#!/usr/bin/env node
import { classifyError, CliError, EXIT } from '../../../packages/core/src/errors';
import { findClosest } from '../../../packages/cli-kit/src/args';
import { runInherited } from '../../../packages/cli-kit/src/child';
import { ALIASES, expandAlias, findExtensions, resolveExtension, type FoundExtension } from '../../../packages/cli-kit/src/discovery';
import { formatCommonTail } from '../../../packages/cli-kit/src/help';
import { wrapText } from '../../../packages/cli-kit/src/wrap';
import { applyOutputMode, printOutput, reportError, type Flags } from '../../../packages/cli-kit/src/output';
import core from '../package.json';
import { CATALOG, findCatalogEntry, type CatalogEntry } from './catalog';
import { changeExtensions, resolvePackages, type InstallAction, type Runner } from './install';
import { askYesNo } from '../../../packages/cli-kit/src/flags';
import { completeWords, completionScript } from './completion';
import { GUIDE_SUMMARY } from './guide';
import { formatDoctor, formatStatus, readStatus, runDoctor } from './status';

// The core `genara`: it knows no commands of its own beyond help and `extension list`. Every other word runs the
// extension that answers it, an executable genara-<word> on the PATH, as kubectl runs kubectl-<name>.

const HELP_WORDS = new Set(['help', '--help', '-h']);
const VERSION_WORDS = new Set(['version', '--version', '-v']);

/** The version of genara: one for the core and the official extensions, which are released together. */
export const CORE_VERSION: string = core.version;

type VersionReport = { version: string; extensions: { name: string; package: string; version: string | null; matches: boolean }[] };

/** The core's version and each installed extension's, by package; an official one at another version is marked. */
export function readVersions(extensions: Map<string, FoundExtension>, version = CORE_VERSION): VersionReport {
  const byPackage = new Map<string, FoundExtension>();
  for (const extension of extensions.values()) byPackage.set(extension.package ?? extension.location, extension);
  const rows = [...byPackage].map(([pkg, extension]) => {
    const official = CATALOG.find((entry) => entry.package === pkg);
    return { name: official?.name ?? pkg, package: pkg, version: extension.version ?? null, matches: !official || extension.version === version, rank: official ? CATALOG.indexOf(official) : CATALOG.length };
  });
  rows.sort((left, right) => left.rank - right.rank);
  return { version, extensions: rows.map(({ rank: _rank, ...row }) => row) };
}

export function formatVersions(report: VersionReport): string {
  const width = Math.max(0, ...report.extensions.map((row) => row.name.length));
  const lines = [`genara ${report.version}`, ...report.extensions.map((row) => `  ${row.name.padEnd(width)}  ${row.version ?? 'unknown'}${row.matches ? '' : '  (differs)'}`)];
  if (report.extensions.some((row) => !row.matches)) lines.push('', 'Extensions of another version may not fit this genara: `genara extension upgrade`, then upgrade genara itself.');
  return lines.join('\n');
}

const readGlobalFlags = (argv: string[]): Flags => ({ json: argv.includes('--json'), quiet: argv.includes('--quiet') || argv.includes('-q'), 'no-color': argv.includes('--no-color') });

const BUILT_IN: [string, string][] = [
  ['guide', GUIDE_SUMMARY],
  ['extension', 'list, install, uninstall or upgrade extensions'],
  ['version', 'the version of genara and of each extension'],
  ['status', 'who is signed in and the project of this folder (also: whoami)'],
  ['doctor', 'what the commands need: node, bun, the extensions, the login'],
  ['completion', 'a completion script for the shell: genara completion zsh|bash'],
  ['help', 'this overview, or the help of a command: genara help <command>'],
];

const installLine = (entry: CatalogEntry): string => `genara extension install ${entry.name}`;

// A package with more words than this (the nouns of a model editor) is one block of words instead of a line per word.
const MANY_WORDS = 8;
const WORD_COLUMN = 16;

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The overview, as kubectl and gh print theirs: every command with what it does, the commands of a model editor as
 * one block, the global options, and at the end where more commands come from.
 */
export function formatOverview(extensions: Map<string, FoundExtension>): string {
  const byPackage = new Map<string, { summary?: string; found: FoundExtension[] }>();
  for (const extension of extensions.values()) {
    const key = extension.package ?? extension.location;
    const entry = byPackage.get(key) ?? { summary: extension.summary, found: [] };
    entry.found.push(extension);
    byPackage.set(key, entry);
  }
  const rows: [string, string][] = [];
  const blocks: string[] = [];
  // The official extensions in the order one meets them (CATALOG), others after them.
  const rank = (pkg: string): number => {
    const index = CATALOG.findIndex((entry) => entry.package === pkg);
    return index === -1 ? CATALOG.length : index;
  };
  const ordered = [...byPackage].sort(([left], [right]) => rank(left) - rank(right)).map(([, entry]) => entry);
  for (const { summary, found } of ordered) {
    if (found.length > MANY_WORDS) {
      const title = capitalize((summary ?? 'more commands').split(':')[0]!.trim());
      blocks.push('', `${title} (genara <noun> <verb>):`, `  ${found.map((extension) => extension.word).sort().join(', ')}`);
      continue;
    }
    // In the order the package lists its words (the PATH finds them alphabetically); a package of one word says
    // what the word does in its summary.
    const words = CATALOG.find((entry) => entry.package === found[0]!.package)?.words ?? [];
    const position = (word: string): number => (words.includes(word) ? words.indexOf(word) : words.length);
    found.sort((left, right) => position(left.word) - position(right.word));
    // `guide` of local-workspace: the core answers it itself, so its own line stands.
    for (const extension of found) if (!BUILT_IN.some(([word]) => word === extension.word)) rows.push([extension.word, extension.help || (found.length === 1 ? (summary ?? '') : '')]);
  }
  // An alias is shown where the command it stands for is installed.
  for (const alias of ALIASES) if (!alias.hidden && resolveExtension(alias.to, extensions)) rows.push([alias.from.join(' '), alias.help]);
  rows.push(...BUILT_IN);
  const width = Math.min(WORD_COLUMN, Math.max(...rows.map(([word]) => word.length)));
  const missing = CATALOG.filter((entry) => !byPackage.has(entry.package));
  return [
    'Usage: genara <command> [options]',
    '',
    'Commands:',
    ...rows.map(([word, text]) => `  ${word.padEnd(width)}  ${text}`.trimEnd()),
    ...blocks,
    '',
    ...formatCommonTail(),
    '',
    'Run `genara <command> --help` for the options and examples of a command.',
    missing.length > 0
      ? `More commands come as extensions, such as ${missing.map((entry) => entry.name).join(', ')}: \`genara extension install <name>\`.`
      : 'More commands come as extensions: `genara extension list --all` shows the official ones.',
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

/** Which official extensions are of another version than genara; undefined when all fit. */
export function formatMismatch(extensions: Map<string, FoundExtension>, version = CORE_VERSION): string | undefined {
  const others = readVersions(extensions, version).extensions.filter((row) => !row.matches);
  if (others.length === 0) return undefined;
  return `hint: genara is ${version}, but ${others.map((row) => `${row.name} is ${row.version ?? 'unknown'}`).join(', ')}. Run \`genara extension upgrade\`, then try again.`;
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

export async function main(given: string[], extensions: Map<string, FoundExtension> = findExtensions(), options: MainOptions = {}): Promise<number> {
  const argv = given[0] === 'help' ? ['help', ...expandAlias(given.slice(1))] : expandAlias(given);
  const flags = readGlobalFlags(argv);
  try {
    const words = argv.filter((word) => !word.startsWith('-'));
    // `genara version`, `--version`, `-v`: the core and every installed extension.
    if (VERSION_WORDS.has(argv[0]!)) {
      const report = readVersions(extensions);
      printOutput(flags, report, [formatVersions(report)], { data: true });
      return 0;
    }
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
      if (topic[0] === 'guide') {
        const { run } = await import('./program.js');
        await run(['guide', '--help']);
        return 0;
      }
      const found = resolveExtension(topic, extensions);
      if (!found) throw buildUnknownError(topic[0]!, extensions);
      return await runFound(found.extension, [...found.rest, '--help']);
    }
    // `genara status`, `genara whoami`: from the files of this machine, no call to the platform.
    if (argv[0] === 'status' || argv[0] === 'whoami') {
      const status = readStatus();
      printOutput(flags, status, formatStatus(status), { data: true });
      return 0;
    }
    if (argv[0] === 'doctor') {
      const checks = runDoctor(extensions, CORE_VERSION);
      printOutput(flags, checks, formatDoctor(checks), { data: true });
      return checks.every((check) => check.ok) ? 0 : 1;
    }
    if (argv[0] === 'completion') {
      const script = completionScript(words[1] ?? '');
      if (!script) throw new CliError('usage', `no completion for the shell "${words[1] ?? ''}"`, 'One of: genara completion zsh, genara completion bash.');
      process.stdout.write(script);
      return 0;
    }
    // What the completion script asks: the words typed so far, then -- and the word being typed.
    if (given[0] === '__complete') {
      const split = given.indexOf('--');
      const before = expandAlias(given.slice(1, split === -1 ? undefined : split).filter((word) => word !== ''));
      const current = split === -1 ? '' : (given[split + 1] ?? '');
      const top = [...new Set([...[...extensions.values()].map((extension) => extension.word.split('-')[0]!), ...ALIASES.filter((alias) => !alias.hidden).map((alias) => alias.from[0]!), ...BUILT_IN.map(([word]) => word), 'whoami', 'version'])];
      for (const word of completeWords(before, current, extensions, top)) console.log(word);
      return 0;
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
    const code = await runFound(found.extension, found.rest);
    // An older extension cannot name this cause itself. JSON on stderr stays one document.
    const mismatch = code === EXIT.error && !flags.json ? formatMismatch(extensions) : undefined;
    if (mismatch) console.error(mismatch);
    return code;
  } catch (error) {
    return reportError(classifyError(error), flags);
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
