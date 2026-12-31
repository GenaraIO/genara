import { databaseLayout, definePlugin, pickMigratedDatabases, rendersService, usesOf, type PluginContext } from '@genara-io/plugin-sdk';
import { mergePythonRequirements } from '@genara-io/plugin-sdk/declaration';
import type { Table } from '@genara-io/model';
import { keepEnumTypes, readEnums } from './enums';
import { renderModels } from './models';
import { planDatabaseKeys, renderSession, REQUIREMENTS } from './session';

const FASTAPI = 'genara/fastapi';
const ALEMBIC = 'genara/alembic';

// The key of a `KEY=value` line: what stands before the first `=`, without whitespace or `#`.
const ENV_KEY = /^([^=#\s]+)=/;

/** .env-example with the keys it lacks appended; a key counts only as the whole key of a line, not as the end of another. */
export function appendEnvKeys(env: string, keys: string[]): string {
  const present = new Set(env.split('\n').map((line) => ENV_KEY.exec(line.trim())?.[1]));
  const missing = keys.filter((key) => !present.has(key));
  if (missing.length === 0) return env;
  return `${env.endsWith('\n') ? env : `${env}\n`}${missing.map((key) => `${key}=\n`).join('')}`;
}

async function addEnvKeys(ctx: PluginContext, root: string, keys: string[]): Promise<void> {
  const path = `${root}/.env-example`;
  const env = await ctx.workspace.read(path);
  if (env === null) return;
  const next = appendEnvKeys(env, keys);
  if (next !== env) await ctx.workspace.write(path, next);
}

export default definePlugin({
  async apply(ctx) {
    const service = ctx.specData.services[ctx.serviceId!];
    if (!service) throw new Error(`unknown service id ${ctx.serviceId}`);
    // In a mixed project a TypeScript service is genara/prisma's.
    if (!rendersService(ctx, FASTAPI)) return;
    const root = `services/${service.name}`;

    // Relational databases only, and only those this installation was chosen for.
    const layout = databaseLayout(ctx.specData, 'genara/sqlalchemy');
    const reached = usesOf(layout, ctx.serviceId!).filter((use) => use.engine !== 'mongodb');
    if (reached.length === 0) return;

    const tables = (ctx.specData.tables ?? {}) as Record<string, Table>;
    const enums = readEnums(ctx.plugins, ctx.specData);
    // Alembic derives its migrations from these models, so its databases keep the enum types they have.
    const ownMigrations = new Set(pickMigratedDatabases(ctx, ALEMBIC).map((database) => database.id));
    const keys = planDatabaseKeys(reached.map((use) => use.name));
    for (const { name, module } of keys) {
      const database = layout.find((entry) => entry.name === name)!;
      await ctx.workspace.write(`${root}/app/db/${module}.py`, renderModels(database.id, database.name, tables, ownMigrations.has(database.id) ? keepEnumTypes(enums) : enums));
    }
    await ctx.workspace.write(`${root}/app/db/__init__.py`, renderSession(keys));

    const requirements = `${root}/requirements.txt`;
    await ctx.workspace.write(requirements, mergePythonRequirements(await ctx.workspace.read(requirements), REQUIREMENTS));
    await addEnvKeys(ctx, root, keys.map((key) => key.envKey));
  },
});
