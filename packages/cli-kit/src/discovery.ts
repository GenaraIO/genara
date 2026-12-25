import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** What an extension's package.json says about it under "genara". */
export type ExtensionManifest = { package?: string; summary?: string; commands?: string[]; source?: string; help?: Record<string, string> };

/** An installed extension for one command word: the program to start, with the words it receives after it. */
export type FoundExtension = {
  /** The command word, dashes for nested words: `plugin`, `login`, `plugin-manifest`. */
  word: string;
  /** Program and leading arguments; the user's remaining words follow. */
  command: string[];
  /** Where it was found: the executable, or the package folder of a checkout. */
  location: string;
  /** The npm package, when the executable belongs to one. */
  package?: string;
  summary?: string;
  /** The version of the package. */
  version?: string;
  /** One line on what the word does, for the overview. */
  help?: string;
};

// An extension executable: genara-<word>, with the suffixes Windows puts on npm's shims.
const EXECUTABLE = /^genara-([a-z][a-z0-9-]*?)(\.cmd|\.exe|\.ps1)?$/;

const isExecutableFile = (file: string): boolean => {
  try {
    const stats = statSync(file);
    return stats.isFile() && (process.platform === 'win32' || (stats.mode & 0o111) !== 0);
  } catch {
    return false;
  }
};

const readJson = (file: string): Record<string, unknown> | null => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
};

// The package.json above an executable's real file: npm links bin/genara-x into the package's own folder.
function findPackageOf(executable: string): { name?: string; version?: string; manifest?: ExtensionManifest } {
  let dir: string;
  try {
    dir = path.dirname(realpathSync(executable));
  } catch {
    return {};
  }
  for (; ; dir = path.dirname(dir)) {
    const json = readJson(path.join(dir, 'package.json'));
    if (json) return { name: typeof json.name === 'string' ? json.name : undefined, version: typeof json.version === 'string' ? json.version : undefined, manifest: json.genara as ExtensionManifest | undefined };
    if (path.dirname(dir) === dir) return {};
  }
}

/** Every genara-<word> executable on the PATH; the first directory wins, as the shell would pick it. */
export function scanPath(pathVariable = process.env.PATH ?? ''): FoundExtension[] {
  const found = new Map<string, FoundExtension>();
  for (const dir of pathVariable.split(path.delimiter).filter(Boolean)) {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      const match = EXECUTABLE.exec(entry);
      if (!match || found.has(match[1]!)) continue;
      const file = path.join(dir, entry);
      if (!isExecutableFile(file)) continue;
      const owner = findPackageOf(file);
      found.set(match[1]!, { word: match[1]!, command: [file], location: file, package: owner.name, version: owner.version, summary: owner.manifest?.summary, help: owner.manifest?.help?.[match[1]!] });
    }
  }
  return [...found.values()];
}

/** The repository root when this file runs from source in a checkout, else null: a bundle in node_modules has no services/ above it. */
export function findCheckoutRoot(own = fileURLToPath(import.meta.url)): string | null {
  if (!own.endsWith('.ts')) return null;
  const root = path.resolve(path.dirname(own), '..', '..', '..');
  return existsSync(path.join(root, 'services')) ? root : null;
}

// A word with more words below it lists them, up to this many; past it the overview shows the word alone.
const MAX_LISTED = 6;

/** The line a word's help shows: its description, else the words below it. From the built program or its rendered commands. */
export function describeWord(description: string, below: string[]): string {
  if (description) return description;
  return below.length > 0 && below.length <= MAX_LISTED ? below.join(', ') : '';
}

// A word src/setup.ts adds by hand (`commandFor(program, ['install'])` in a file of src/): its description, else none.
function describeHandWritten(serviceDir: string, word: string): string {
  const src = path.join(serviceDir, 'src');
  const pattern = new RegExp(`commandFor\\(program, \\[['"]${word}['"]\\]\\)\\s*\\.description\\((['"])((?:(?!\\1)[^\\\\]|\\\\.)*)\\1\\)`);
  for (const file of existsSync(src) ? readdirSync(src).filter((name) => name.endsWith('.ts')) : []) {
    const match = pattern.exec(readFileSync(path.join(src, file), 'utf8'));
    // The rendered program gives a word an empty one.
    if (match?.[2]) return match[2];
  }
  return '';
}

// In a checkout the line comes from the rendered commands: src/commands/<word>.ts, or the files of the words below it.
function describeFromSource(serviceDir: string, word: string): string {
  const commands = path.join(serviceDir, 'src', 'commands');
  const own = path.join(commands, `${word}.ts`);
  const description = existsSync(own) ? (/\.description\(("(?:[^"\\]|\\.)*")\)/.exec(readFileSync(own, 'utf8'))?.[1] ?? '""') : JSON.stringify(describeHandWritten(serviceDir, word));
  const files = existsSync(commands) ? readdirSync(commands) : [];
  const below = [...new Set(files.filter((file) => file.startsWith(`${word}-`)).map((file) => file.slice(word.length + 1).replace(/\.ts$/, '').split('-')[0]!))];
  return describeWord(JSON.parse(description) as string, below.sort());
}

/** The extensions of a checkout, run from their source with this runtime: services/<name>/package.json with "genara". */
export function scanCheckout(root: string, runtime = process.execPath): FoundExtension[] {
  const dir = path.join(root, 'services');
  return readdirSync(dir).flatMap((name) => {
    const json = readJson(path.join(dir, name, 'package.json'));
    const manifest = json?.genara as ExtensionManifest | undefined;
    if (!manifest?.source || !manifest.commands) return [];
    const source = path.join(dir, name, manifest.source);
    const serviceDir = path.join(dir, name);
    return manifest.commands.map((word) => ({ word, command: [runtime, source, word], location: serviceDir, package: manifest.package ?? String(json!.name), version: typeof json!.version === 'string' ? json!.version : undefined, summary: manifest.summary, help: describeFromSource(serviceDir, word) }));
  });
}

/** All extensions this program can start, by word. From a checkout its own extensions win over the PATH. */
export function findExtensions(env: NodeJS.ProcessEnv = process.env): Map<string, FoundExtension> {
  const root = findCheckoutRoot();
  const all = [...(root ? scanCheckout(root) : []), ...scanPath(env.PATH)];
  const byWord = new Map<string, FoundExtension>();
  for (const extension of all) if (!byWord.has(extension.word)) byWord.set(extension.word, extension);
  return byWord;
}

/**
 * The extension for the start of a word list and the words left for it, longest name first as kubectl does:
 * `plugin manifest x` tries genara-plugin-manifest, then genara-plugin with `manifest x`.
 */
export function resolveExtension(words: string[], extensions: Map<string, FoundExtension>): { extension: FoundExtension; rest: string[] } | null {
  const lead = words.findIndex((word) => word.startsWith('-'));
  const head = lead === -1 ? words : words.slice(0, lead);
  for (let length = head.length; length > 0; length -= 1) {
    const extension = extensions.get(head.slice(0, length).join('-'));
    if (extension) return { extension, rest: words.slice(length) };
  }
  return null;
}

/**
 * Names that read better than the ones the commands were built with, or that an older version had; the old ones keep
 * working. A hidden alias is accepted but not listed: `pull` was called `run` before CLI 0.4.
 */
export const ALIASES: { from: string[]; to: string[]; append?: string[]; help: string; hidden?: boolean }[] = [
  { from: ['logout'], to: ['login'], append: ['--logout'], help: 'sign out of the platform (genara login --logout)' },
  { from: ['run'], to: ['pull'], help: 'pull the render of the linked project once (now genara pull)', hidden: true },
  { from: ['render'], to: ['plugin', 'dev'], append: ['--once'], help: 'render a specification with plugins once (now genara plugin dev --once)', hidden: true },
  { from: ['publish'], to: ['plugin', 'publish'], help: 'publish a plugin to the catalog (now genara plugin publish)', hidden: true },
];

/** The command line with an alias in front replaced by the command it stands for. */
export function expandAlias(argv: string[]): string[] {
  for (const alias of ALIASES) {
    if (alias.from.every((word, index) => argv[index] === word)) return [...alias.to, ...argv.slice(alias.from.length), ...(alias.append ?? [])];
  }
  return argv;
}
