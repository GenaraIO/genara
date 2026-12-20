import { buildDatabaseFiles, definePlugin, type DatabaseFile, type PluginContext } from '@genara-io/plugin-sdk';
import type { Collection } from '@genara-io/model';
import type { Enums } from './enums.js';
import { buildEnvKey, buildMigrateDockerfile, buildPackageJson, buildPipeline, buildReadme, databaseDir } from './files.js';
import { buildMigrateScript, collectionPlan } from './mongo.js';

const PLUGIN_ID = 'genara/mongodb';
const GITLAB_CI = 'genara/gitlab-ci-yml';

/** The collections of one group, each with the validation of its own database; a name taken twice is refused. */
function planGroup(ctx: PluginContext, group: DatabaseFile, enums: Enums): ReturnType<typeof collectionPlan> {
  const plans = group.databaseIds.flatMap((databaseId) => {
    const collections = Object.values(ctx.specData.collections ?? {}).filter((collection): collection is Collection => collection.databaseId === databaseId);
    return collectionPlan(collections, ctx.specData.databases?.[databaseId]?.validation ?? 'strict', enums).collections;
  });
  const seen = new Set<string>();
  for (const plan of plans) {
    if (seen.has(plan.name)) {
      throw new Error(`The MongoDB database ${group.name} (${group.members.join(', ')}) would hold two collections named "${plan.name}". Rename one or put the databases into different groups.`);
    }
    seen.add(plan.name);
  }
  return { collections: plans.sort((left, right) => left.name.localeCompare(right.name)) };
}

export default definePlugin({
  async apply(ctx) {
    // The installation's databaseIds narrow the list; a group is one MongoDB database.
    const groups = buildDatabaseFiles(ctx, PLUGIN_ID, 'collection');
    const enums = (ctx.specData as { enums?: Enums }).enums ?? {};
    for (const group of groups) {
      const root = databaseDir(group.name);
      await ctx.workspace.write(`${root}/collections.json`, `${JSON.stringify(planGroup(ctx, group, enums), null, 2)}\n`);
      await ctx.workspace.write(`${root}/migrate.mjs`, buildMigrateScript(buildEnvKey(group.name)));
      await ctx.workspace.write(`${root}/package.json`, buildPackageJson(group.name));
      await ctx.workspace.write(`${root}/README.md`, buildReadme(group.name, group.members));
      await ctx.workspace.write(`${root}/Dockerfile.migrate`, buildMigrateDockerfile(group.name));
      if (ctx.plugins.has(GITLAB_CI)) await ctx.workspace.write(`${root}/.gitlab-ci.yml`, buildPipeline(group.name));
    }
    if (groups.length > 0) ctx.log('info', `${groups.length} MongoDB database(s): ${groups.map((group) => `${group.name} (${group.members.join(', ')})`).join(', ')}`);
  },
});
