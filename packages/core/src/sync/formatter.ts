import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { z } from 'zod';
import { STATE_DIR } from '../config';
import { CliError } from '../errors';
import { isTrusted, trust } from '../plugins/trust';

export type FormatterName = 'prettier' | 'biome' | 'command';

/** The formatter a folder of the project declares, run as the project installed it. Null when it cannot format the text. */
export type Formatter = { name: FormatterName; dir: string; format: (text: string, file: string) => Promise<string | null> };

/** A formatter the project declares in a package.json but has not installed yet. */
export type MissingFormatter = { name: FormatterName; dir: string };

export type FormatterLookup = { formatter?: Formatter; missing?: MissingFormatter };

/** A formatter of the project's own choice: it reads the file on stdin and prints the formatted text. */
export type FormatCommand = { files: string; command: string[] };

/** The commands .genara/project.json names, and whether this computer has allowed exactly these. */
export type FormatSetup = { declared: FormatCommand[]; allowed: boolean };

export type CommandFormatter = Formatter & { files: string };

const FORMAT_TRUST_ID = 'format-command';
const COMMAND_TIMEOUT_MS = 30_000;

const formatCommandsSchema = z.array(z.strictObject({ files: z.string().min(1), command: z.array(z.string().min(1)).min(1) }));

const buildFormatChecksum = (commands: FormatCommand[]): string => createHash('sha256').update(JSON.stringify(commands)).digest('hex');

/** The format commands of a linked folder; none when project.json is missing or names none. */
export function readFormatSetup(root: string): FormatSetup {
  let declared: unknown;
  try {
    declared = (JSON.parse(readFileSync(path.join(root, STATE_DIR, 'project.json'), 'utf8')) as { format?: unknown }).format;
  } catch {
    return { declared: [], allowed: true };
  }
  if (declared === undefined) return { declared: [], allowed: true };
  const parsed = formatCommandsSchema.safeParse(declared);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw new CliError('usage', `.genara/project.json: format.${issue.path.join('.')}: ${issue.message}`, 'Each entry needs "files", a glob such as "**/*.py", and "command", the program and its arguments, such as ["ruff", "format", "-"].');
  }
  return { declared: parsed.data, allowed: parsed.data.length === 0 || isTrusted(FORMAT_TRUST_ID, buildFormatChecksum(parsed.data)) };
}

/** Remembers on this computer that exactly these commands may run; a changed command asks again. */
export const allowFormatCommands = (commands: FormatCommand[]): void => trust(FORMAT_TRUST_ID, buildFormatChecksum(commands));

/** Runs each command from the project root, without a shell; a failure is noted once and leaves the file unformatted. */
export function buildCommandFormatters(root: string, commands: FormatCommand[], failures: Set<string>): CommandFormatter[] {
  return commands.map(({ files, command }) => {
    const [program, ...args] = command as [string, ...string[]];
    return {
      name: 'command',
      dir: '.',
      files,
      async format(text, file) {
        const relative = path.relative(root, file).split(path.sep).join('/');
        const result = spawnSync(program, args.map((arg) => arg.replaceAll('{file}', relative)), { cwd: root, input: text, encoding: 'utf8', timeout: COMMAND_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
        // An empty answer to a non-empty file means the command wrote elsewhere, not that the file is empty now.
        if (result.status === 0 && (result.stdout !== '' || text === '')) return result.stdout;
        const said = result.stderr?.trim().split('\n')[0];
        const reason = result.error ? result.error.message : result.status === 0 ? 'printed nothing; it must read stdin and print the result' : `exited with ${result.status ?? result.signal}${said ? `: ${said}` : ''}`;
        failures.add(`${command.join(' ')} ${reason}`);
        return null;
      },
    };
  });
}

// Code files only (.ts .tsx .js .jsx .mjs .cjs .mts .cts): what a format script covers. A README or Dockerfile stays as rendered.
const CODE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

export const isCodeFile = (file: string): boolean => CODE_FILE.test(file);

const readDeclared = (packageJson: string): Set<string> => {
  try {
    const manifest = JSON.parse(readFileSync(packageJson, 'utf8')) as { dependencies?: object; devDependencies?: object };
    return new Set([...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.devDependencies ?? {})]);
  } catch {
    return new Set();
  }
};

type PrettierApi = {
  resolveConfig: (file: string, options: { editorconfig: boolean; useCache: boolean }) => Promise<Record<string, unknown> | null>;
  format: (text: string, options: Record<string, unknown>) => Promise<string>;
};

function loadPrettier(dir: string): Formatter | undefined {
  let entry: string;
  try {
    entry = createRequire(path.join(dir, 'package.json')).resolve('prettier');
  } catch {
    return undefined;
  }
  let api: Promise<PrettierApi> | undefined;
  return {
    name: 'prettier',
    dir,
    async format(text, file) {
      try {
        api ??= import(entry).then((module: { default?: PrettierApi } & PrettierApi) => module.default ?? module);
        const prettier = await api;
        // Same lookup as the prettier CLI: .editorconfig included; no cache, so watch sees a changed .prettierrc.
        const options = (await prettier.resolveConfig(file, { editorconfig: true, useCache: false })) ?? {};
        return await prettier.format(text, { ...options, filepath: file });
      } catch {
        return null;
      }
    },
  };
}

// The native binary the @biomejs/biome launcher would start, found without the launcher's need for node.
function findBiomeBinary(dir: string): string | undefined {
  if (process.env.BIOME_BINARY) return process.env.BIOME_BINARY;
  let launcher: string;
  try {
    launcher = createRequire(path.join(dir, 'package.json')).resolve('@biomejs/biome/package.json');
  } catch {
    return undefined;
  }
  const require = createRequire(launcher);
  const binary = process.platform === 'win32' ? 'biome.exe' : 'biome';
  for (const variant of ['', '-musl']) {
    try {
      const found = path.join(path.dirname(require.resolve(`@biomejs/cli-${process.platform}-${process.arch}${variant}/package.json`)), binary);
      if (existsSync(found)) return found;
    } catch {
      // Not this variant; the next one, or none.
    }
  }
  return undefined;
}

function loadBiome(dir: string): Formatter | undefined {
  const binary = findBiomeBinary(dir);
  if (!binary) return undefined;
  return {
    name: 'biome',
    dir,
    async format(text, file) {
      // Run from the folder that declares biome, so biome.json there applies, as `biome format` does.
      const result = spawnSync(binary, ['format', `--stdin-file-path=${path.relative(dir, file)}`], { cwd: dir, input: text, encoding: 'utf8' });
      return result.status === 0 ? result.stdout : null;
    },
  };
}

/**
 * The formatter for one file: the first format command whose glob matches wins. Else, for a code file, the
 * nearest package.json up to the project root that declares @biomejs/biome or prettier decides; Biome wins over prettier.
 */
export function pickFormatter(root: string, file: string, cache = new Map<string, FormatterLookup>(), commands: CommandFormatter[] = []): FormatterLookup {
  // Globs match the path from the project root with forward slashes, on Windows too.
  const custom = commands.find((entry) => path.posix.matchesGlob(file, entry.files));
  if (custom) return { formatter: custom };
  if (!isCodeFile(file)) return {};
  const top = path.resolve(root);
  let dir = path.dirname(path.resolve(top, file));
  while (dir === top || dir.startsWith(top + path.sep)) {
    const known = cache.get(dir);
    if (known) return known;
    const declared = readDeclared(path.join(dir, 'package.json'));
    const name: FormatterName | undefined = declared.has('@biomejs/biome') ? 'biome' : declared.has('prettier') ? 'prettier' : undefined;
    if (name) {
      const formatter = name === 'biome' ? loadBiome(dir) : loadPrettier(dir);
      const lookup: FormatterLookup = formatter ? { formatter } : { missing: { name, dir: path.relative(top, dir) || '.' } };
      cache.set(dir, lookup);
      return lookup;
    }
    if (dir === top) break;
    dir = path.dirname(dir);
  }
  return {};
}
