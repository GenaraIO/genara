import { builtinModules } from 'node:module';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { $ } from 'bun';

// Builds the npm packages of the command line into dist/npm/<name>, one per folder in cli/ (kit is bundled into each):
//   core        @genara-io/cli             `genara`: help, `extension list`, and the dispatch to genara-<word>
//   cloud       @genara-io/cli-cloud       login, link, run, watch, publish
//   serve       @genara-io/cli-serve       serve, init, and the local database; carries the built web app in app/
//   edit-local  @genara-io/cli-edit-local  <noun> <verb> on local projects, through `genara serve api`
//   edit-cloud  @genara-io/cli-edit-cloud  cloud <noun> <verb> on platform projects
//   plugin      @genara-io/cli-plugin      render, plugin dev|pack|trust
// Each package is one node bundle with a small bin per command word; what the bundle still imports becomes its
// dependencies. Nothing is published here: a person runs `npm publish` in each folder.
//
//   bun scripts/build-cli.ts [--local] [names...]
// --local: the workspace packages as file: links to this checkout, for `npm i -g dist/npm/<name>` before they are on npm.

const root = resolve(import.meta.dir, '..');
const out = join(root, 'dist', 'npm');
const readJson = (file: string): Record<string, any> => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file: string, value: unknown): void => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

const args = process.argv.slice(2);
const local = args.includes('--local');
// Every folder under cli/ with a package.json is a package; kit is the shared code bundled into them.
const ALL = readdirSync(join(root, 'cli')).filter((dir) => existsSync(join(root, 'cli', dir, 'package.json')));
const names = args.filter((arg) => !arg.startsWith('--'));
const selected = names.length > 0 ? names : ALL;
for (const name of selected) if (!ALL.includes(name)) throw new Error(`no cli package ${name}; one of ${ALL.join(', ')}`);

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
  const pattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"'.\/][^"']*)["']/g;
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
const RENDERS = new Set(['plugin', 'serve']);

const shared = { license: 'SEE LICENSE IN LICENSE.md', engines: { node: '>=24' }, repository: { type: 'git', url: 'git+https://github.com/genara-io/genara.git' } };

// The web app for the serve package: the standalone server without its traced node_modules (npm never packs those; the
// package's dependencies stand in), the static files, the migrations, and the hashed externals to link at start.
function copyWebApp(target: string): string[] {
  const standalone = join(root, 'packages', 'frontend', '.next', 'standalone');
  if (!existsSync(join(standalone, 'packages', 'frontend', 'server.js'))) throw new Error('the serve package needs the built web app: run `bun run build:app` first');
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

for (const name of selected) {
  const source = join(root, 'cli', name);
  const manifest = readJson(join(source, 'package.json'));
  const target = join(out, name);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(join(target, 'dist', 'bin'), { recursive: true });

  // One entry that exports run(); the bins call it with their word, so one bundle serves every word of the package.
  const entry = join(target, 'entry.ts');
  writeFileSync(
    entry,
    name === 'core'
      ? `import { main } from ${JSON.stringify(join(source, 'src', 'main.ts'))};\nexport async function run(argv: string[]): Promise<void> { process.exitCode = await main(argv); }\n`
      : `import { extension } from ${JSON.stringify(join(source, 'src', 'main.ts'))};\nimport { runExtension } from ${JSON.stringify(join(root, 'packages', 'cli-kit', 'src', 'extension.ts'))};\nexport const run = (word: string, argv: string[]): Promise<void> => runExtension(extension, [word, ...argv]);\n`,
  );
  // --splitting keeps the lazy imports lazy, so a command that needs no database never loads its driver.
  await $`bun build ${entry} --target node --format esm --splitting --packages external --outdir ${join(target, 'dist')} --entry-naming main.js`.cwd(root).quiet();
  rmSync(entry);

  const words: string[] = name === 'core' ? [] : manifest.genara.commands;
  const bin: Record<string, string> = {};
  const writeBin = (command: string, call: string): void => {
    const file = join(target, 'dist', 'bin', `${command}.js`);
    writeFileSync(file, `#!/usr/bin/env node\nimport { run } from '../main.js';\nawait ${call};\n`);
    chmodSync(file, 0o755);
    bin[command] = `dist/bin/${command}.js`;
  };
  if (name === 'core') writeBin('genara', 'run(process.argv.slice(2))');
  for (const word of words) writeBin(`genara-${word}`, `run(${JSON.stringify(word)}, process.argv.slice(2))`);

  const needed = listImports(join(target, 'dist'));
  if (RENDERS.has(name)) for (const pkg of PLUGIN_HOST) needed.add(pkg);
  const files = ['dist', 'README.md', 'LICENSE.md'];
  if (name === 'serve') {
    for (const pkg of copyWebApp(target)) needed.add(pkg);
    files.push('app');
  }
  const dependencies = Object.fromEntries([...needed].sort().map((pkg) => [pkg, pickVersion(pkg)]));
  writeJson(join(target, 'package.json'), {
    name: manifest.name,
    version: manifest.version,
    ...shared,
    description: manifest.description,
    type: 'module',
    bin,
    files,
    ...(manifest.genara ? { genara: { summary: manifest.genara.summary, commands: words } } : {}),
    dependencies,
  });
  cpSync(join(root, 'LICENSE.md'), join(target, 'LICENSE.md'));
  cpSync(join(root, 'docs', 'CLI.md'), join(target, 'README.md'));
  console.log(`built ${manifest.name} in ${target}: ${Object.keys(bin).join(', ')}; ${Object.keys(dependencies).length} dependencies`);
}
if (local) console.log('with file: links to the workspace packages of this checkout');
