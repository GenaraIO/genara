import { afterAll, afterEach, describe, expect, it } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { allowFormatCommands, buildCommandFormatters, isCodeFile, pickFormatter, readFormatSetup, type FormatCommand } from '../../lib/cli/formatter';

const roots: string[] = [];
const freshRoot = (): string => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'genara-format-')));
  roots.push(root);
  return root;
};
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const writeFile = (file: string, content: string): void => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
};
const declare = (dir: string, devDependencies: Record<string, string>): void => writeFile(path.join(dir, 'package.json'), JSON.stringify({ devDependencies }));

// The prettier this package resolves, linked into a fake project as if `bun install` put it there.
const installPrettier = (dir: string): void => {
  const prettier = path.dirname(createRequire(import.meta.url).resolve('prettier/package.json'));
  mkdirSync(path.join(dir, 'node_modules'), { recursive: true });
  symlinkSync(prettier, path.join(dir, 'node_modules', 'prettier'));
};

// A biome package with a native binary that is a shell script: upper-cases stdin, or fails on the word "broken".
const installFakeBiome = (dir: string, variant = ''): void => {
  const modules = path.join(dir, 'node_modules', '@biomejs');
  writeFile(path.join(modules, 'biome', 'package.json'), JSON.stringify({ name: '@biomejs/biome' }));
  const cli = path.join(modules, `cli-${process.platform}-${process.arch}${variant}`);
  writeFile(path.join(cli, 'package.json'), JSON.stringify({ name: `@biomejs/cli-${process.platform}-${process.arch}${variant}` }));
  const binary = path.join(cli, process.platform === 'win32' ? 'biome.exe' : 'biome');
  writeFile(binary, '#!/bin/sh\ninput=$(cat)\ncase "$input" in *broken*) exit 1;; esac\nprintf "%s" "$input" | tr a-z A-Z\n');
  chmodSync(binary, 0o755);
};

describe('isCodeFile', () => {
  it('takes script files and leaves the rest', () => {
    expect(['a.ts', 'a.tsx', 'a.js', 'a.jsx', 'a.mjs', 'a.cjs', 'a.mts', 'a.cts'].every(isCodeFile)).toBe(true);
    expect(['README.md', 'package.json', 'Dockerfile', 'a.yaml', 'a.d.ts.map'].some(isCodeFile)).toBe(false);
  });
});

describe('pickFormatter', () => {
  const biomeBinary = process.env.BIOME_BINARY;
  afterEach(() => {
    if (biomeBinary === undefined) delete process.env.BIOME_BINARY;
    else process.env.BIOME_BINARY = biomeBinary;
  });
  delete process.env.BIOME_BINARY;

  it('picks nothing for a file that is not code, or a project that declares no formatter', () => {
    const root = freshRoot();
    declare(root, { typescript: '^5.0.0' });

    expect(pickFormatter(root, 'services/a/README.md')).toEqual({});
    expect(pickFormatter(root, 'services/a/src/a.ts')).toEqual({});
  });

  it('reads a broken package.json as declaring nothing', () => {
    const root = freshRoot();
    writeFile(path.join(root, 'package.json'), '{ not json');

    expect(pickFormatter(root, 'a.ts')).toEqual({});
  });

  it('names prettier as missing while the declaring service has not installed it', () => {
    const root = freshRoot();
    declare(path.join(root, 'services', 'orders'), { prettier: '^3.4.2' });

    expect(pickFormatter(root, 'services/orders/src/orders.controller.ts')).toEqual({ missing: { name: 'prettier', dir: 'services/orders' } });
  });

  it('names biome as missing at the project root', () => {
    const root = freshRoot();
    declare(root, { '@biomejs/biome': '2.6.11' });

    expect(pickFormatter(root, 'src/a.ts')).toEqual({ missing: { name: 'biome', dir: '.' } });
  });

  it('formats with the installed prettier and the .prettierrc of the service', async () => {
    const root = freshRoot();
    const service = path.join(root, 'services', 'orders');
    declare(service, { prettier: '^3.4.2' });
    installPrettier(service);
    writeFile(path.join(service, '.prettierrc'), JSON.stringify({ singleQuote: true }));
    const file = path.join(service, 'src', 'orders.controller.ts');

    const { formatter } = pickFormatter(root, 'services/orders/src/orders.controller.ts');

    expect(formatter?.name).toBe('prettier');
    expect(await formatter!.format('import  { A } from "./a";\nexport class X {\nconstructor(private readonly a:  A) {}\n}\n', file)).toBe(
      "import { A } from './a';\nexport class X {\n  constructor(private readonly a: A) {}\n}\n",
    );
    expect(await formatter!.format('export class {{', file)).toBeNull();
  });

  it('asks the cache before looking again', () => {
    const root = freshRoot();
    declare(root, { prettier: '^3.4.2' });
    const cache = new Map();
    const first = pickFormatter(root, 'a.ts', cache);
    declare(root, {});

    expect(pickFormatter(root, 'b.ts', cache)).toBe(first);
  });

  it('runs the native biome binary from the declaring folder, and lets biome win over prettier there', async () => {
    const root = freshRoot();
    declare(root, { prettier: '^3.4.2', '@biomejs/biome': '2.6.11' });
    installFakeBiome(root);

    const { formatter } = pickFormatter(root, 'src/a.ts');

    expect(formatter?.name).toBe('biome');
    expect(await formatter!.format('const a = 1;', path.join(root, 'src', 'a.ts'))).toBe('CONST A = 1;');
    expect(await formatter!.format('broken', path.join(root, 'src', 'a.ts'))).toBeNull();
  });

  it('finds the musl build of biome', () => {
    const root = freshRoot();
    declare(root, { '@biomejs/biome': '2.6.11' });
    installFakeBiome(root, '-musl');

    expect(pickFormatter(root, 'a.ts').formatter?.name).toBe('biome');
  });

  it('names biome as missing when its package has no binary for this machine', () => {
    const root = freshRoot();
    declare(root, { '@biomejs/biome': '2.6.11' });
    writeFile(path.join(root, 'node_modules', '@biomejs', 'biome', 'package.json'), '{}');

    expect(pickFormatter(root, 'a.ts')).toEqual({ missing: { name: 'biome', dir: '.' } });
  });

  it('takes BIOME_BINARY first, as the biome launcher does', () => {
    const root = freshRoot();
    declare(root, { '@biomejs/biome': '2.6.11' });
    process.env.BIOME_BINARY = '/somewhere/biome';

    expect(pickFormatter(root, 'a.ts').formatter?.name).toBe('biome');
  });
});

describe('format commands', () => {
  const trustFile = process.env.GENARA_TRUST_FILE;
  afterEach(() => {
    if (trustFile === undefined) delete process.env.GENARA_TRUST_FILE;
    else process.env.GENARA_TRUST_FILE = trustFile;
  });

  const UPPER: FormatCommand = { files: '**/*.py', command: ['tr', 'a-z', 'A-Z'] };
  const linkWith = (root: string, format: unknown): void => writeFile(path.join(root, '.genara', 'project.json'), JSON.stringify({ projectId: 'p-1', format }));
  const useTrustFile = (root: string): void => {
    process.env.GENARA_TRUST_FILE = path.join(root, 'trusted.json');
  };

  it('names no commands without a project.json or a format list, and an empty list needs no trust', () => {
    const root = freshRoot();
    expect(readFormatSetup(root)).toEqual({ declared: [], allowed: true });
    linkWith(root, undefined);
    expect(readFormatSetup(root)).toEqual({ declared: [], allowed: true });
    linkWith(root, []);
    expect(readFormatSetup(root)).toEqual({ declared: [], allowed: true });
  });

  it('blocks commands until this computer allows exactly them, and asks again once they change', () => {
    const root = freshRoot();
    useTrustFile(root);
    linkWith(root, [UPPER]);
    expect(readFormatSetup(root)).toEqual({ declared: [UPPER], allowed: false });

    allowFormatCommands([UPPER]);
    expect(readFormatSetup(root).allowed).toBe(true);

    linkWith(root, [{ ...UPPER, command: ['rm', '-rf', '.'] }]);
    expect(readFormatSetup(root).allowed).toBe(false);
  });

  it('rejects a malformed format list with the place of the mistake', () => {
    const root = freshRoot();
    linkWith(root, [{ files: '**/*.py', command: [] }]);
    expect(() => readFormatSetup(root)).toThrow('.genara/project.json: format.0.command:');
    linkWith(root, [{ files: '**/*.py', command: 'ruff format -' }]);
    expect(() => readFormatSetup(root)).toThrow('format.0.command');
  });

  it('pipes the file through the command from the project root and passes its path for {file}', async () => {
    const root = freshRoot();
    const failures = new Set<string>();
    const [upper, named] = buildCommandFormatters(root, [UPPER, { files: '*.txt', command: ['sh', '-c', 'cat >/dev/null; printf "%s|%s" "$0" "$(pwd)"', '{file}'] }], failures);

    expect(await upper!.format('x = 1\n', path.join(root, 'app', 'main.py'))).toBe('X = 1\n');
    expect(await named!.format('text', path.join(root, 'sub', 'a.txt'))).toBe(`sub/a.txt|${root}`);
    expect(await upper!.format('', path.join(root, 'empty.py'))).toBe('');
    expect(failures.size).toBe(0);
  });

  it('notes each failure and leaves the file alone', async () => {
    const root = freshRoot();
    const failures = new Set<string>();
    const build = (command: string[]) => buildCommandFormatters(root, [{ files: '*', command }], failures)[0]!;

    expect(await build(['sh', '-c', 'echo bad input >&2; exit 3']).format('x', path.join(root, 'a'))).toBeNull();
    expect(await build(['sh', '-c', 'exit 4']).format('x', path.join(root, 'a'))).toBeNull();
    expect(await build(['true']).format('x', path.join(root, 'a'))).toBeNull();
    expect(await build(['sh', '-c', 'kill -TERM $$']).format('x', path.join(root, 'a'))).toBeNull();
    expect(await build(['genara-no-such-formatter']).format('x', path.join(root, 'a'))).toBeNull();

    expect([...failures]).toEqual([
      'sh -c echo bad input >&2; exit 3 exited with 3: bad input',
      'sh -c exit 4 exited with 4',
      'true printed nothing; it must read stdin and print the result',
      'sh -c kill -TERM $$ exited with SIGTERM',
      expect.stringContaining('genara-no-such-formatter') as unknown as string,
    ]);
  });

  it('lets the first matching command win over prettier and biome, for any kind of file', () => {
    const root = freshRoot();
    declare(root, { prettier: '^3.4.2' });
    installPrettier(root);
    const commands = buildCommandFormatters(root, [UPPER, { files: 'docs/**', command: ['cat'] }, { files: '**/*.md', command: ['tr', 'a', 'b'] }], new Set());

    expect(pickFormatter(root, 'app/main.py', new Map(), commands).formatter).toBe(commands[0]);
    expect(pickFormatter(root, 'docs/guide.md', new Map(), commands).formatter).toBe(commands[1]);
    expect(pickFormatter(root, 'src/a.ts', new Map(), commands).formatter?.name).toBe('prettier');
    expect(pickFormatter(root, 'README', new Map(), commands)).toEqual({});
  });
});
