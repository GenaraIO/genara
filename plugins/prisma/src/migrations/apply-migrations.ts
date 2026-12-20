import type { DatabaseFile, PluginContext } from '@genara-io/plugin-sdk';
import type { Enums } from '../postgres/enums';
import { renderSchema } from '../postgres/schema';
import {
  BASE_CI_TEMPLATES,
  DOCKERFILE_MIGRATE,
  IMAGE_JOBS,
  POSTGRES_CONFIG,
  SQLITE_SCHEMA,
  buildDeriveJob,
  buildDriftJob,
  buildPackageJson,
  buildReadme,
  buildSqliteConfig,
  buildSqliteMigrateImage,
  buildUnitPipeline,
} from './files';

const GITLAB_CI = 'genara/gitlab-ci-yml';
const DOCKERFILE = 'genara/dockerfile';
const BASE_CI = 'services/.gitlab-ci-service-base.yml';

async function appendOnce(ctx: PluginContext, path: string, marker: string, block: string): Promise<void> {
  const current = await ctx.workspace.read(path);
  if (current === null || current.includes(marker)) return;
  await ctx.workspace.write(path, current + block);
}

/**
 * Prisma deploys the migrations of the databases: for each PostgreSQL database the folder of io.genara.postgresql gets a schema,
 * a config over its SQL, a migrate image and, with io.genara.gitlab-ci-yml, a pipeline with a drift gate; each SQLite file a deploy over its SQL.
 */
export async function applyMigrations(ctx: PluginContext, postgres: DatabaseFile[], sqlite: DatabaseFile[]): Promise<void> {
  const postgresMajor = String(ctx.config.options.postgresMajor ?? '16');
  const derive = ctx.config.options.deriveMigrations === true;

  // io.genara.sqlite puts the SQL into databases/<file>/prisma/migrations when the migrations are Prisma's.
  for (const file of sqlite) {
    const root = `databases/${file.name}`;
    await ctx.workspace.write(`${root}/prisma/schema.prisma`, SQLITE_SCHEMA);
    await ctx.workspace.write(`${root}/prisma.config.ts`, buildSqliteConfig(file.name));
    await ctx.workspace.write(`${root}/Dockerfile.migrate`, buildSqliteMigrateImage(file.name));
  }

  const enums = (ctx.specData as { enums?: Enums }).enums ?? {};
  for (const group of postgres) {
    const root = `databases/${group.name}`;
    // A database io.genara.alembic or io.genara.goose migrates has no migrations folder of io.genara.postgresql.
    if (!(await ctx.workspace.exists(`${root}/migrations/migration_lock.toml`))) continue;
    await ctx.workspace.write(`${root}/prisma/schema.prisma`, renderSchema(group.databaseIds, ctx.specData.tables ?? {}, ctx.specData.databases ?? {}, enums));
    await ctx.workspace.write(`${root}/prisma.config.ts`, POSTGRES_CONFIG);
    await ctx.workspace.write(`${root}/package.json`, buildPackageJson(group.name));
    await ctx.workspace.write(`${root}/README.md`, buildReadme(group.name, group.members));
    await ctx.workspace.write(`${root}/Dockerfile.migrate`, DOCKERFILE_MIGRATE);

    if (!ctx.plugins.has(GITLAB_CI)) continue;
    const ciPath = `${root}/.gitlab-ci.yml`;
    await ctx.workspace.write(ciPath, buildUnitPipeline(group.name) + buildDriftJob(postgresMajor) + (derive ? buildDeriveJob(postgresMajor) : ''));

    // The image needs a registry pipeline to push to; without io.genara.dockerfile there is none.
    if (!ctx.plugins.has(DOCKERFILE)) continue;
    await appendOnce(ctx, BASE_CI, '.image-migrate:', BASE_CI_TEMPLATES);
    await appendOnce(ctx, ciPath, ':build:migrate":', IMAGE_JOBS);
  }
}
