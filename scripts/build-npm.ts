import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { $ } from 'bun';

// Builds the two npm packages into dist/npm after `bun run build`:
//   cli     @genara-io/cli     the command line as one node bundle; init, render --project and serve ask the studio
//   studio  @genara-io/studio  the web app (Next standalone server) with its migrations
// Neither is published here: a person runs `npm publish` in each folder.

const root = resolve(import.meta.dir, '..');
const out = join(root, 'dist', 'npm');
const readJson = (file: string): Record<string, any> => JSON.parse(readFileSync(join(root, file), 'utf8'));
const writeJson = (file: string, value: unknown): void => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

const app = readJson('package.json');
const sdk = readJson('packages/plugin-sdk/package.json');
const declaration = readJson('packages/declaration/package.json');
const engine = readJson('packages/engine/package.json');
const testing = readJson('packages/plugin-testing/package.json');
const genarajs = readJson('packages/genarajs/package.json');
const spec = readJson('packages/model/package.json');
const shared = { version: app.version, license: 'SEE LICENSE IN LICENSE.md', engines: { node: '>=24' }, repository: { type: 'git', url: 'git+https://github.com/genara-io/genara.git' } };

// --local: the two workspace packages as file: links for a global install from this checkout (`npm i -g dist/npm/cli`),
// since they are not on npm yet. Without it, the ranges a publish needs.
const local = process.argv.includes('--local');
const depend = (dir: string, version: string): string => (local ? `file:${resolve(root, dir)}` : `^${version}`);
const SDK = depend('packages/plugin-sdk', sdk.version);
const hostPackages = {
  '@genara-io/declaration': depend('packages/declaration', declaration.version),
  '@genara-io/plugin-sdk': SDK,
  '@genara-io/engine': depend('packages/engine', engine.version),
  '@genara-io/plugin-testing': depend('packages/plugin-testing', testing.version),
  // Plugin bundles keep @genara-io/* external, and the nestjs and swagger plugins import genarajs.
  '@genara-io/genarajs': depend('packages/genarajs', genarajs.version),
};
const SPEC = depend('packages/model', spec.version);

if (!existsSync(join(root, '.next', 'standalone', 'server.js'))) throw new Error('run `bun run build` first: .next/standalone/server.js is missing');
rmSync(out, { recursive: true, force: true });

// cli: the host packages stay external so one installed SDK serves the plugins too; the database drivers are external
// because only the studio carries them, and the cli reaches the database through the studio.
const cli = join(out, 'cli');
mkdirSync(join(cli, 'dist'), { recursive: true });
// --splitting keeps the lazy imports lazy: without it the bundler inlines them and the database driver loads at startup.
await $`bun build ${join(root, 'src/cli/main.ts')} --target node --format esm --splitting --banner ${'#!/usr/bin/env node'} --outdir ${join(cli, 'dist')} --entry-naming cli.js --external ${'@genara-io/*'} --external typescript --external ${'@libsql/*'} --external libsql --external ${'@prisma/*'}`.quiet();
chmodSync(join(cli, 'dist/cli.js'), 0o755);
writeJson(join(cli, 'package.json'), {
  name: '@genara-io/cli',
  ...shared,
  description: 'The Genara command line: link a folder to a project, render the model into it, watch for changes, publish plugins.',
  type: 'module',
  bin: { genara: 'dist/cli.js' },
  files: ['dist', 'README.md', 'LICENSE.md'],
  dependencies: {
    ...hostPackages,
    '@genara-io/model': SPEC,
    typescript: app.devDependencies.typescript,
  },
});
cpSync(join(root, 'LICENSE.md'), join(cli, 'LICENSE.md'));
cpSync(join(root, 'docs/CLI.md'), join(cli, 'README.md'));

// studio: server.js and .next from the standalone build, the migrations, and the runtime dependencies as a normal
// package.json (npm never packs node_modules, so the traced copy of the standalone build is left behind on purpose).
const studio = join(out, 'studio');
mkdirSync(join(studio, 'bin'), { recursive: true });
const standalone = join(root, '.next', 'standalone');
cpSync(join(standalone, 'server.js'), join(studio, 'server.js'));
cpSync(join(standalone, '.next'), join(studio, '.next'), { recursive: true, filter: (source) => !source.includes(`${join(standalone, '.next')}/node_modules`) });
cpSync(join(root, '.next', 'static'), join(studio, '.next', 'static'), { recursive: true });
// The hashed external links of the standalone build, as a list the studio recreates on its own machine.
function listExternals(dir: string, prefix = ''): { alias: string; package: string }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((entry) => {
    const file = join(dir, entry);
    // Keeps what follows the last "node_modules/" of the link target: the package name, scoped or not.
    if (lstatSync(file).isSymbolicLink()) return [{ alias: `${prefix}${entry}`, package: readlinkSync(file).replace(/^.*node_modules\//, '') }];
    return listExternals(file, `${prefix}${entry}/`);
  });
}
writeJson(join(studio, '.next', 'externals.json'), listExternals(join(standalone, '.next', 'node_modules')));
mkdirSync(join(studio, 'scripts'), { recursive: true });
cpSync(join(root, 'scripts/studio-link-externals.cjs'), join(studio, 'scripts/link-externals.cjs'));
cpSync(join(root, 'databases'), join(studio, 'databases'), { recursive: true });
if (existsSync(join(root, 'public'))) cpSync(join(root, 'public'), join(studio, 'public'), { recursive: true });
writeFileSync(
  join(studio, 'bin/genara-studio.js'),
  [
    '#!/usr/bin/env node',
    '// Starts the Genara studio on the loopback address; GENARA_APP_DIR tells the server where its migrations are.',
    "const path = require('node:path');",
    "process.env.GENARA_APP_DIR = path.resolve(__dirname, '..');",
    "process.env.HOSTNAME ??= '127.0.0.1';",
    "require('../scripts/link-externals.cjs').linkExternals(process.env.GENARA_APP_DIR);",
    "require('../server.js');",
    '',
  ].join('\n'),
);
chmodSync(join(studio, 'bin/genara-studio.js'), 0o755);
const runtime = app.dependencies as Record<string, string>;
writeJson(join(studio, 'package.json'), {
  name: '@genara-io/studio',
  ...shared,
  description: 'The Genara studio: the local modeling web app with its code generator.',
  bin: { 'genara-studio': 'bin/genara-studio.js' },
  scripts: { postinstall: 'node scripts/link-externals.cjs' },
  files: ['bin', 'scripts', 'server.js', '.next', 'databases', 'public', 'README.md', 'LICENSE.md'],
  dependencies: { ...runtime, ...hostPackages, '@genara-io/model': SPEC },
});
cpSync(join(root, 'LICENSE.md'), join(studio, 'LICENSE.md'));
cpSync(join(root, 'README.md'), join(studio, 'README.md'));

console.log(`built ${cli} and ${studio}${local ? ' with file: links to this checkout' : ''}`);
