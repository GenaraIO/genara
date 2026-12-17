import { buildAppUnits, buildDatabaseFiles, ciFileOf, databaseLayout, definePlugin, findServiceRuntime, type AppUnit, type PluginContext, type RuntimeProfile } from '@genara-io/plugin-sdk';

const POSTGRESQL = 'genara/postgresql';
const MONGODB = 'genara/mongodb';
const MIGRATORS = ['genara/alembic', 'genara/goose'];

/**
 * The database folders that may have a pipeline: one per group of io.genara.postgresql and of io.genara.mongodb, and one per
 * relational database io.genara.alembic or io.genara.goose may migrate in a folder of its own.
 */
function listDatabaseUnits(ctx: PluginContext): string[] {
  const relational = ctx.plugins.has(POSTGRESQL) ? buildDatabaseFiles(ctx, POSTGRESQL).map((group) => group.name) : [];
  const documents = ctx.plugins.has(MONGODB) ? buildDatabaseFiles(ctx, MONGODB, 'collection').map((group) => group.name) : [];
  const migrated = MIGRATORS.filter((pluginId) => ctx.plugins.has(pluginId)).flatMap((pluginId) =>
    databaseLayout(ctx.specData, pluginId)
      .filter((database) => (database.kind ?? (database.engine === 'mongodb' ? 'collection' : 'relational')) === 'relational')
      .map((database) => database.name),
  );
  return [...new Set([...relational, ...documents, ...migrated])].sort((left, right) => left.localeCompare(right));
}

// Whole-pipeline gate: feature branches and MRs trigger no run.
const WORKFLOW_GATE = `workflow:
  rules:
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
`;

// Job names carry the unit: in the parent pipeline every child's bare `test` looked alike, and
// a red one could not be told apart (measured on the platform this mirrors, 2026-08-25).
// No default on purpose -- a silent default would give every service the same names again.
const SERVICE_BASE = `# Shared job templates for every service pipeline. Jobs cd into $SERVICE_PATH
# themselves: $CI_PROJECT_DIR is the monorepo root, GitLab does not cd into the
# folder a triggered include came from.
spec:
  inputs:
    unit:
      description: 'Unit name; prefix of every job name, so the templates below can name their needs.'
---
${WORKFLOW_GATE}
stages:
  - test
  - build
  - package
  - manifest
  - scan
  - deploy
`;

// The database pipelines of io.genara.prisma and io.genara.mongodb run bun whatever language the services use.
const DEFAULT_TOOLCHAINS: Record<string, string[]> = { bun: ['bun install --frozen-lockfile'] };

/** One shared install step per toolchain, bun first; two framework plugins must not define one differently. */
function collectToolchains(runtimes: { pluginId: string; runtime: RuntimeProfile }[]): [string, string[]][] {
  const owners = new Map<string, string>();
  const installs = new Map(Object.entries(DEFAULT_TOOLCHAINS));
  for (const { pluginId, runtime } of runtimes) {
    const { name, install } = runtime.toolchain;
    const owner = owners.get(name);
    if (owner !== undefined && owner !== pluginId && installs.get(name)!.join('\n') !== install.join('\n')) {
      throw new Error(`toolchain "${name}" is installed differently by ${owner} and ${pluginId}`);
    }
    owners.set(name, pluginId);
    installs.set(name, install);
  }
  return [...installs.entries()].sort(([left], [right]) => (left === 'bun' ? -1 : right === 'bun' ? 1 : left.localeCompare(right)));
}

const formatScript = (commands: string[]): string => commands.map((command) => `    - ${command}`).join('\n');

const renderServiceBase = (toolchains: [string, string[]][]): string =>
  SERVICE_BASE + toolchains.map(([name, install]) => `\n.${name}-install:\n  script:\n${formatScript(install)}\n`).join('');

// `exists` in the same rule as `changes`: both must hold, so a trigger never includes a file no plugin wrote.
const trigger = (unit: string, changes: string[], file: string): string => `
${unit}:trigger:
  rules:
    - changes:
${changes.map((pattern) => `        - ${pattern}`).join('\n')}
      exists:
        - ${file}
  trigger:
    include:
      - local: ${file}
    strategy: depend
`;

const appTrigger = (app: AppUnit): string => trigger(app.name, [`${app.dir}/**/*`], ciFileOf(app));

function rootPipeline(apps: AppUnit[], databases: string[]): string {
  // `changes:` per trigger: a push that touches one service builds one service. Without it every
  // push rebuilt every child pipeline (measured on the platform this mirrors, 2026-10-04).
  const triggers = [
    ...apps.map(appTrigger),
    ...databases.map((name) => trigger(`${name}-database`, [`databases/${name}/**/*`], `databases/${name}/.gitlab-ci.yml`)),
  ];
  return `# One child pipeline per app and per database; the child files own their jobs.
${WORKFLOW_GATE}${triggers.join('')}`;
}

const serviceHead = (name: string, path: string): string => `spec:
  inputs:
    unit:
      default: ${name}
---

include:
  - local: 'services/.gitlab-ci-service-base.yml'
    inputs:
      unit: $[[ inputs.unit ]]

variables:
  SERVICE_NAME: $[[ inputs.unit ]]
  SERVICE_PATH: ${path}
`;

const testJob = (name: string, path: string, runtime: RuntimeProfile): string => `${serviceHead(name, path)}
"$[[ inputs.unit ]]:test":
  stage: test
  image: ${runtime.toolchain.image}
  before_script:
    - cd "$SERVICE_PATH"
  script:
    - !reference [.${runtime.toolchain.name}-install, script]
${formatScript(runtime.test.run)}
${runtime.test.coverage ? `  coverage: '/${runtime.test.coverage}/'\n` : ''}  artifacts:
    when: always
    reports:
      junit:
        - "$SERVICE_PATH/${runtime.test.junit}"
`;

export default definePlugin({
  async apply(ctx) {
    // One pipeline per app: a service on its own, or a group that is built and deployed as one.
    const apps = buildAppUnits(ctx);

    await ctx.workspace.write('.gitlab-ci.yml', rootPipeline(apps, listDatabaseUnits(ctx)));

    // The runtime of an app is the one of its first service: the services of a group share one framework plugin.
    const runtimes = apps.map((app) => ({ app, found: findServiceRuntime(ctx, app.serviceIds[0]) }));
    const toolchains = collectToolchains(runtimes.flatMap(({ found }) => (found ? [found] : [])));
    // io.genara.dockerfile and io.genara.eslint read this file back this same run to append their jobs.
    await ctx.workspace.write('services/.gitlab-ci-service-base.yml', renderServiceBase(toolchains));

    // Per-app pipelines only where a framework plugin renders the app, from its runtime profile.
    // io.genara.dockerfile, io.genara.prisma and io.genara.helm append their jobs to this file.
    for (const { app, found } of runtimes) {
      if (found) await ctx.workspace.write(ciFileOf(app), testJob(app.name, app.dir, found.runtime));
    }
  },
});
