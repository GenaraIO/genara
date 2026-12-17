import { applyBootstrap, HELPERS, type PluginContext } from '@genara-io/plugin-sdk';
import { addImport } from './add-import.js';
import { inUnit, unitsOf, type Unit } from './units.js';

// The zod range genara/zod installs, so an app with both carries one major.
const ZOD_VERSION = '^4.4.3';

type EnvKey = { key: string; description?: string; secret: boolean; value?: string };

function keysOf(ctx: PluginContext, unit: Unit): EnvKey[] {
  const variables = ctx.specData.variables ?? {};
  const services = ctx.specData.services ?? {};
  const byKey = new Map<string, { entry: EnvKey; serviceId: string }>();
  for (const association of Object.values(ctx.specData.variableServiceAssociations ?? {})) {
    if (!unit.serviceIds.includes(association.serviceId)) continue;
    const variable = variables[association.variableId];
    if (!variable) continue;
    const secret = variable.kind === 'secret';
    // The service's own value, else the project default; empty means no default to fall back on.
    const value = secret ? '' : (association.overrideValue ?? variable.value);
    const key = HELPERS.constant(variable.name);
    const entry: EnvKey = { key, description: variable.description, secret, ...(value === '' ? {} : { value }) };
    const known = byKey.get(key);
    // The services of an app share one environment: two values for one key cannot both hold.
    if (known && known.entry.value !== entry.value) {
      throw new Error(`variable ${key} has different values for ${services[known.serviceId]?.name} and ${services[association.serviceId]?.name}, and an app has one environment`);
    }
    byKey.set(key, { entry, serviceId: association.serviceId });
  }
  return [...byKey.values()].map((item) => item.entry).sort((a, b) => a.key.localeCompare(b.key));
}

const render = (keys: EnvKey[]): string => `import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const schema = z.object({
${keys
  .map((entry) => {
    // A description is spec text: "*/" in it would end the comment and turn the rest into code (CWE-94).
    const doc = [entry.description, entry.secret ? 'Secret — never log it.' : undefined].filter(Boolean).join(' ').replaceAll('*/', '*\\/');
    const fallback = entry.value === undefined ? '' : `.default(${JSON.stringify(entry.value)})`;
    return `${doc ? `  /** ${doc} */\n` : ''}  ${entry.key}: z.string().min(1)${fallback},`;
  })
  .join('\n')}
});

export type Env = z.infer<typeof schema>;

// A delivery plugin may mount secrets as files (SECRETS_DIR/<KEY>); a file fills a missing variable, never overrides a set one.
function withSecretFiles(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const dir = source.SECRETS_DIR;
  if (!dir) return source;
  const merged = { ...source };
  for (const key of Object.keys(schema.shape)) {
    if (merged[key] !== undefined) continue;
    const file = join(dir, key);
    if (existsSync(file)) merged[key] = readFileSync(file, 'utf8').trim();
  }
  return merged;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = schema.safeParse(withSecretFiles(source));
  if (result.success) return result.data;
  const keys = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))].sort();
  throw new Error(\`Missing or empty environment variables: \${keys.join(', ')}\`);
}
`;

/** A validated environment in every app that has variables: src/config/env.ts, loaded in main.ts before the app listens. */
export async function writeEnvConfig(ctx: PluginContext): Promise<void> {
  for (const unit of unitsOf(ctx)) {
    // An app without variables gets no schema: an empty one would only add a file to maintain.
    const keys = keysOf(ctx, unit);
    if (keys.length === 0) continue;

    await ctx.workspace.write(inUnit(unit, 'src/config/env.ts'), render(keys));
    await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), { dependencies: { zod: ZOD_VERSION } });

    const mainPath = inUnit(unit, 'src/main.ts');
    const main = await ctx.workspace.read(mainPath);
    if (main === null) throw new Error(`io.genara.nestjs left no ${mainPath} to weave into`);

    const result = applyBootstrap({ path: mainPath, source: main }, [{ hook: 'beforeListen', call: 'loadEnv()' }]);
    for (const skipped of result.skipped) ctx.log('info', `${mainPath}: ${skipped}`);
    const woven = result.applied.length > 0 ? addImport(result.source, "import { loadEnv } from './config/env';") : result.source;
    if (woven !== main) await ctx.workspace.write(mainPath, woven);
  }
}
