import { builtinModules } from 'node:module';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describeWord } from '../packages/cli-kit/src/discovery';

// Builds the npm packages of the command line into dist/npm/<service>, one per command line service in services/ whose
// package.json names its npm package under "genara" (genara/commander renders them; packages/cli-kit is bundled in):
//   extension-manager   @genara-io/cli                 `genara`: help, `extension list|install|...`, and the dispatch to genara-<word>
//   render-sync         @genara-io/render-sync         login, link, run, watch: the renders of a platform project
//   local-workspace     @genara-io/local-workspace     studio, init, guide, and the local database; carries the built web app in app/
//   model-editor        @genara-io/model-editor        model <noun> <verb> on the project of the folder, local or on the platform
//   plugin-authoring    @genara-io/plugin-authoring    render, publish, plugin dev|pack|trust
// Each package is one node bundle of the service's src/program.ts with a small bin per command word. The libraries of
// this repository (packages/*) are bundled in, so a release of the command line never waits for one on npm; what the
// bundle still imports becomes its dependencies. Nothing is published here: npm-publish.yml stages the folders.
//
//   bun scripts/build-cli.ts [--local] [services...]
// Every package gets the one version of genara; `bun scripts/cli-version.ts <version>` sets it.
// --local: the workspace packages as file: links to this checkout, for `npm i -g dist/npm/<name>` before they are on npm.

const root = resolve(import.meta.dir, '..');
const out = join(root, 'dist', 'npm');
const readJson = (file: string): Record<string, any> => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file: string, value: unknown): void => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

const args = process.argv.slice(2);
const local = args.includes('--local');
// Every service whose package.json names an npm package under "genara" is one, named by its folder.
const ALL = readdirSync(join(root, 'services')).filter((dir) => existsSync(join(root, 'services', dir, 'package.json')) && readJson(join(root, 'services', dir, 'package.json')).genara?.package);
const names = args.filter((arg) => !arg.startsWith('--'));
const selected = names.length > 0 ? names : ALL;
for (const name of selected) if (!ALL.includes(name)) throw new Error(`no command line service ${name}; one of ${ALL.join(', ')}`);
// One version for all of them (scripts/cli-version.ts sets it): the core tells an extension of another version.
const versions = new Set(ALL.map((name) => readJson(join(root, 'services', name, 'package.json')).version as string));
if (versions.size !== 1) throw new Error(`the command line services have different versions (${[...versions].join(', ')}); set one with \`bun scripts/cli-version.ts <version>\``);

// Where a dependency's version comes from: the workspace packages, then the declared ranges, then what is installed.
const workspace = new Map(readdirSync(join(root, 'packages')).flatMap((dir) => {
  const file = join(root, 'packages', dir, 'package.json');
  if (!existsSync(file)) return [];
  const json = readJson(file);
  return [[json.name as string, local ? `file:${join(root, 'packages', dir)}` : `^${json.version}`] as const];
}));
const app = readJson(join(root, 'package.json'));
const frontend = readJson(join(root, 'packages', 'frontend', 'package.json'));
const declared: Record<string, string> = { ...app.devDependencies, ...frontend.dependencies, ...app.dependencies };
function pickVersion(pkg: string): string {
  const range = workspace.get(pkg) ?? declared[pkg];
  if (range) return range;
  const installed = join(root, 'node_modules', pkg, 'package.json');
  if (existsSync(installed)) return `^${readJson(installed).version}`;
  throw new Error(`the bundle imports ${pkg}, which is neither declared nor installed`);
}

const BUILTINS = new Set(builtinModules);
const packageOf = (specifier: string): string | null => {
  if (specifier.startsWith('node:') || specifier.startsWith('bun:') || BUILTINS.has(specifier.split('/')[0]!)) return null;
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]!;
};

// Every bare import a built file keeps: static, dynamic and re-exports.
function listImports(dir: string): Set<string> {
  const found = new Set<string>();
  // A specifier as npm names packages: @scope/name or name, then a subpath. Text such as `…from").option("` in a
  // help string is no import, and its "specifier" starts with a character no package name has.
  const pattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']((?:@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*(?:\/[^"'\s]*)?)["']/g;
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
    const text = readFileSync(join(entry.parentPath, entry.name), 'utf8');
    for (const match of text.matchAll(pattern)) {
      const pkg = packageOf(match[1]!);
      if (pkg) found.add(pkg);
    }
  }
  return found;
}

// The packages plugin programs import at run time: a package that renders with plugins installs them beside itself,
// so one SDK serves the plugins and the host (findNodeModules looks for it there).
const PLUGIN_HOST = ['@genara-io/declaration', '@genara-io/plugin-sdk', '@genara-io/engine', '@genara-io/plugin-testing', '@genara-io/genarajs', '@genara-io/model', 'typescript'];
const RENDERS = new Set(['plugin-authoring', 'local-workspace']);

const shared = { license: 'SEE LICENSE IN LICENSE.md', engines: { node: '>=24' }, repository: { type: 'git', url: 'git+https://github.com/GenaraIO/genara.git' } };

// The web app for the local-workspace package: the standalone server without its traced node_modules (npm never packs those; the
// package's dependencies stand in), the static files, the migrations, and the hashed externals to link at start.
function copyWebApp(target: string): string[] {
  const standalone = join(root, 'packages', 'frontend', '.next', 'standalone');
  if (!existsSync(join(standalone, 'packages', 'frontend', 'server.js'))) throw new Error('local-workspace needs the built web app: run `bun run build:app` first');
  const appDir = join(target, 'app');
  const nextDir = join(standalone, 'packages', 'frontend', '.next');
  mkdirSync(join(appDir, 'frontend'), { recursive: true });
  cpSync(join(standalone, 'packages', 'frontend', 'server.js'), join(appDir, 'frontend', 'server.js'));
  cpSync(join(standalone, 'packages', 'frontend', 'package.json'), join(appDir, 'frontend', 'package.json'));
  cpSync(nextDir, join(appDir, 'frontend', '.next'), { recursive: true, filter: (source) => !source.startsWith(join(nextDir, 'node_modules')) });
  cpSync(join(root, 'packages', 'frontend', '.next', 'static'), join(appDir, 'frontend', '.next', 'static'), { recursive: true });
  if (existsSync(join(root, 'packages', 'frontend', 'public'))) cpSync(join(root, 'packages', 'frontend', 'public'), join(appDir, 'frontend', 'public'), { recursive: true });
  cpSync(join(root, 'databases'), join(appDir, 'databases'), { recursive: true });
  const links: { alias: string; package: string }[] = [];
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir)) {
      const file = join(dir, entry);
      const stat = lstatSync(file);
      if (stat.isSymbolicLink()) links.push({ alias: `${prefix}${entry}`, package: readlinkSync(file).replace(/^.*node_modules\//, '') });
      else if (stat.isDirectory()) walk(file, `${prefix}${entry}/`);
    }
  };
  if (existsSync(join(nextDir, 'node_modules'))) walk(join(nextDir, 'node_modules'), '');
  writeJson(join(appDir, 'externals.json'), links);
  // What the server needs at run time: the declared packages among those its traced node_modules held. Their own
  // dependencies, platform builds such as @libsql/<os>-<cpu> included, npm resolves on the installing machine.
  const traced = join(standalone, 'node_modules');
  const top = existsSync(traced) ? readdirSync(traced).filter((entry) => !entry.startsWith('.')).flatMap((entry) => (entry.startsWith('@') ? readdirSync(join(traced, entry)).map((sub) => `${entry}/${sub}`) : [entry])) : [];
  return [...new Set([...top, ...links.map((link) => link.package)])].filter((pkg) => pkg in declared || workspace.has(pkg));
}

// Every package import stays an import, except the libraries of this repository: those are bundled in from their dist.
const externalsButWorkspace: import('bun').BunPlugin = {
  name: 'externals-but-workspace',
  setup(build) {
    // A bare specifier: neither a relative path nor an absolute one.
    build.onResolve({ filter: /^[^./]/ }, (args) => {
      const pkg = packageOf(args.path);
      return pkg && workspace.has(pkg) ? undefined : { path: args.path, external: true };
    });
  },
};

for (const name of selected) {
  const source = join(root, 'services', name);
  const manifest = readJson(join(source, 'package.json'));
  const isCore = !manifest.genara.commands;
  const target = join(out, name);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(join(target, 'dist', 'bin'), { recursive: true });

  // The program exports run(argv); the bins call it with their word, so one bundle serves every word of the package.
  // Splitting keeps the lazy imports lazy, so a command that needs no database never loads its driver.
  const built = await Bun.build({
    entrypoints: [join(source, 'src', 'program.ts')],
    outdir: join(target, 'dist'),
    target: 'node',
    format: 'esm',
    splitting: true,
    naming: { entry: 'main.js' },
    plugins: [externalsButWorkspace],
  });
  if (!built.success) throw new AggregateError(built.logs, `bundling ${name} failed`);

  const words: string[] = isCore ? [] : manifest.genara.commands;
  // One line per word for the overview of the core: the description of the program's command, else the words below it.
  const help: Record<string, string> = {};
  if (!isCore) {
    const { buildProgram } = (await import(join(source, 'src', 'program.ts'))) as { buildProgram: () => import('commander').Command };
    for (const command of buildProgram().commands) {
      if (words.includes(command.name())) help[command.name()] = describeWord(command.description(), command.commands.map((below) => below.name()).sort());
    }
  }
  const bin: Record<string, string> = {};
  const writeBin = (command: string, argv: string): void => {
    const file = join(target, 'dist', 'bin', `${command}.js`);
    writeFileSync(file, `#!/usr/bin/env node\nimport { run } from '../main.js';\nawait run(${argv});\n`);
    chmodSync(file, 0o755);
    bin[command] = `dist/bin/${command}.js`;
  };
  if (isCore) writeBin('genara', 'process.argv.slice(2)');
  for (const word of words) writeBin(`genara-${word}`, `[${JSON.stringify(word)}, ...process.argv.slice(2)]`);

  const needed = listImports(join(target, 'dist'));
  if (RENDERS.has(name)) for (const pkg of PLUGIN_HOST) needed.add(pkg);
  const files = ['dist', 'README.md', 'LICENSE.md'];
  if (name === 'local-workspace') {
    for (const pkg of copyWebApp(target)) needed.add(pkg);
    files.push('app');
  }
  const dependencies = Object.fromEntries([...needed].sort().map((pkg) => [pkg, pickVersion(pkg)]));
  writeJson(join(target, 'package.json'), {
    name: manifest.genara.package,
    version: manifest.version,
    ...shared,
    description: manifest.description,
    type: 'module',
    bin,
    files,
    ...(isCore ? {} : { genara: { summary: manifest.genara.summary, commands: words, help } }),
    dependencies,
  });
  cpSync(join(root, 'LICENSE.md'), join(target, 'LICENSE.md'));
  cpSync(join(root, 'docs', 'CLI.md'), join(target, 'README.md'));
  console.log(`built ${manifest.genara.package} in ${target}: ${Object.keys(bin).join(', ')}; ${Object.keys(dependencies).length} dependencies`);
}
if (local) console.log('with file: links to the workspace packages of this checkout');
