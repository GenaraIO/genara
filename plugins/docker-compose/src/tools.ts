import { mergeConfig, selectTools, type PluginConfig, type PluginContext, type ToolRef } from '@genara-io/plugin-sdk';

const VALKEY = 'genara/valkey';
const PGVECTOR = 'genara/pgvector';
// Where the two tool plugins leave their output: the Valkey chart template and the pgvector init script of a tool.
const VALKEY_TEMPLATE = 'deployment-config/app/templates/tools-valkey.yaml';
const valkeyScriptPath = (tool: string): string => `deployment-config/tools/${tool}.valkey.acl.sh`;
const pgvectorSqlPath = (tool: string): string => `deployment-config/tools/${tool}.pgvector.sql`;

type ValkeySettings = { image: string; persistence: boolean; user: string; group: string };
// The ACL script of one Valkey tool and the password variables it reads, e.g. ACL_BILLING_API_PASSWORD.
type AclScript = { script: string; variables: string[] };
type PgvectorSettings = { image: string };

import { COMPOSE_ROOT } from './compose.js';

export const TOOLS_FILE = `${COMPOSE_ROOT}/docker-compose.tools.yaml`;
export const ENV_FILE = `${COMPOSE_ROOT}/.env.tools.example`;
export const README_FILE = `${COMPOSE_ROOT}/README-tools.md`;

// "my-cache" becomes "MY_CACHE_PASSWORD": a tool name is lowercase letters, digits and dashes, and the regex turns every dash into an underscore.
const passwordKey = (tool: ToolRef): string => `${tool.name.toUpperCase().replace(/-/g, '_')}_PASSWORD`;

// Matches a password variable the ACL script of genara/valkey reads, such as $ACL_BILLING_API_PASSWORD, and captures its name.
const ACL_VARIABLE = /\$(ACL_[A-Z0-9_]+_PASSWORD)/g;

const readVariables = (script: string): string[] => [...new Set([...script.matchAll(ACL_VARIABLE)].map((found) => found[1]!))];

// "cache" and ACL_BILLING_API_PASSWORD become CACHE_BILLING_API_PASSWORD, the name in .env.
const composeVariable = (tool: ToolRef, variable: string): string => `${tool.name.toUpperCase().replace(/-/g, '_')}_${variable.slice('ACL_'.length)}`;

// The options a tool plugin resolved for this project: its manifest defaults under the stored values, none of its code.
function resolveOptions(ctx: PluginContext, id: string): Record<string, unknown> | undefined {
  const parent = ctx.plugins.get(id);
  if (!parent) return undefined;
  const stored = (ctx.specData.plugins ?? []).find((entry) => entry.id === id)?.configuration as Partial<PluginConfig> | undefined;
  return mergeConfig(parent.manifest, stored).options;
}

const text = (options: Record<string, unknown>, key: string, plugin: string): string => {
  const value = options[key];
  if (typeof value !== 'string') throw new Error(`${plugin} left no text for ${key}`);
  return value;
};

// Matches "runAsUser: 999" or "runAsGroup: 1000" in the chart template of genara/valkey and captures the number.
const RUN_AS_USER = /runAsUser: (\d+)/;
const RUN_AS_GROUP = /runAsGroup: (\d+)/;

/** The user the Valkey chart template runs as: read from the file genara/valkey wrote, so the two cannot drift. */
async function readRunAs(ctx: PluginContext): Promise<{ user: string; group: string }> {
  const template = await ctx.workspace.read(VALKEY_TEMPLATE);
  const user = template?.match(RUN_AS_USER)?.[1];
  const group = template?.match(RUN_AS_GROUP)?.[1];
  if (user === undefined || group === undefined) throw new Error(`${VALKEY_TEMPLATE} has no runAsUser and runAsGroup to take over`);
  return { user, group };
}

/** One Valkey tool as a service: the ACL script builds the users at start, the root is read-only and the volume is the only writable path. */
export function valkeyService(tool: ToolRef, settings: ValkeySettings, acl: AclScript): string {
  return [
    `  ${tool.name}:`,
    `    image: ${settings.image}`,
    '    restart: unless-stopped',
    `    user: "${settings.user}:${settings.group}"`,
    `    command: ["sh", "-c", "sh /acl.sh && exec valkey-server --aclfile /acl/users.acl --appendonly ${settings.persistence ? 'yes' : 'no'} --save \\"\\""]`,
    ...(acl.variables.length > 0
      ? ['    environment:', ...acl.variables.map((variable) => `      ${variable}: \${${composeVariable(tool, variable)}:?set ${composeVariable(tool, variable)} in .env}`)]
      : []),
    '    read_only: true',
    '    cap_drop: ["ALL"]',
    '    security_opt: ["no-new-privileges:true"]',
    '    tmpfs: ["/tmp", "/acl"]',
    '    configs:',
    `      - source: ${tool.name}-acl`,
    '        target: /acl.sh',
    '    healthcheck:',
    '      test: ["CMD", "valkey-cli", "--user", "probe", "--pass", "probe", "--no-auth-warning", "ping"]',
    '      interval: 2s',
    '      timeout: 5s',
    '      retries: 30',
    '    volumes:',
    `      - ${tool.name}-data:/data`,
  ].join('\n');
}

/** One pgvector tool as a service: the init script runs once on the first start of an empty volume. */
export function pgvectorService(tool: ToolRef, settings: PgvectorSettings): string {
  return [
    `  ${tool.name}:`,
    `    image: ${settings.image}`,
    '    restart: unless-stopped',
    '    environment:',
    `      POSTGRES_PASSWORD: \${${passwordKey(tool)}:?set ${passwordKey(tool)} in .env}`,
    '    healthcheck:',
    '      test: ["CMD-SHELL", "pg_isready -U postgres"]',
    '      interval: 2s',
    '      timeout: 5s',
    '      retries: 30',
    '    configs:',
    `      - source: ${tool.name}-init`,
    '        target: /docker-entrypoint-initdb.d/10-pgvector.sql',
    '    volumes:',
    `      - ${tool.name}-data:/var/lib/postgresql`,
  ].join('\n');
}

// Matches every dollar sign and nothing else: compose interpolates "$", so a literal one is written "$$".
const DOLLAR = /\$/g;

/** Doubles every dollar sign, so compose reads the script literally. */
export const escapeDollars = (text: string): string => text.replace(DOLLAR, '$$$$');

// The init script as an inline compose config, indented under its key.
const configBlock = (key: string, content: string): string =>
  `  ${key}:\n    content: |\n${escapeDollars(content.trimEnd())
    .split('\n')
    .map((line) => `      ${line}`)
    .join('\n')}`;

/** The external tools as their own compose file, next to the one of the services: one container per Valkey or pgvector tool. */
export async function writeTools(ctx: PluginContext): Promise<void> {
  const valkeyOptions = resolveOptions(ctx, VALKEY);
  const pgvectorOptions = resolveOptions(ctx, PGVECTOR);
  // A tool plugin that is not in the stack has run nothing: its tools stay out of the file.
  const valkeys = valkeyOptions ? selectTools(ctx.specData, VALKEY) : [];
  const vectors = pgvectorOptions ? selectTools(ctx.specData, PGVECTOR) : [];
  if (valkeys.length === 0 && vectors.length === 0) {
    ctx.log('info', 'no tool is installed on Valkey or pgvector — nothing to compose');
    return;
  }
  const valkeySettings: ValkeySettings | undefined =
    valkeyOptions && valkeys.length > 0
      ? { image: text(valkeyOptions, 'image', VALKEY), persistence: valkeyOptions.persistence === true, ...(await readRunAs(ctx)) }
      : undefined;
  const pgvectorSettings: PgvectorSettings | undefined = pgvectorOptions ? { image: text(pgvectorOptions, 'image', PGVECTOR) } : undefined;
  const sql = new Map<string, string>();
  for (const tool of vectors) {
    const script = await ctx.workspace.read(pgvectorSqlPath(tool.name));
    if (script === null) throw new Error(`${PGVECTOR} left no ${pgvectorSqlPath(tool.name)} to take over`);
    sql.set(tool.name, script);
  }

  const acl = new Map<string, AclScript>();
  for (const tool of valkeys) {
    const script = await ctx.workspace.read(valkeyScriptPath(tool.name));
    if (script === null) throw new Error(`${VALKEY} left no ${valkeyScriptPath(tool.name)} to take over`);
    acl.set(tool.name, { script, variables: readVariables(script) });
  }

  const services = [...valkeys.map((tool) => valkeyService(tool, valkeySettings!, acl.get(tool.name)!)), ...vectors.map((tool) => pgvectorService(tool, pgvectorSettings!))];
  const volumes = [...valkeys, ...vectors].map((tool) => `  ${tool.name}-data:`);
  const configs = [...valkeys.map((tool) => configBlock(`${tool.name}-acl`, acl.get(tool.name)!.script)), ...vectors.map((tool) => configBlock(`${tool.name}-init`, sql.get(tool.name)!))];
  const file = [
    '# Written by genara/docker-compose. Run it together with the main file:',
    '#   docker compose -f docker-compose.yaml -f docker-compose.tools.yaml up',
    'services:',
    services.join('\n'),
    '',
    'volumes:',
    volumes.join('\n'),
    ...(configs.length > 0 ? ['', 'configs:', configs.join('\n')] : []),
    '',
  ].join('\n');
  await ctx.workspace.write(TOOLS_FILE, file);
  await ctx.workspace.write(
    ENV_FILE,
    [...valkeys.flatMap((tool) => acl.get(tool.name)!.variables.map((variable) => `${composeVariable(tool, variable)}=\n`)), ...vectors.map((tool) => `${passwordKey(tool)}=\n`)].join(''),
  );
  await ctx.workspace.write(
    README_FILE,
    `# Compose tools\n\nOne service per tool, reachable from the other services of the same Compose project by its name.\n\n${[
      ...valkeys.map((tool) => `- **${tool.name}** (Valkey): \`redis://${tool.name}:6379\`. Each client service is its own Valkey user, and the user \`default\` is off. Set ${acl.get(tool.name)!.variables.map((variable) => `\`${composeVariable(tool, variable)}\``).join(', ') || 'no password (no service points at it)'} in \`.env\`; a client reads its own as \`${tool.name.toUpperCase().replace(/-/g, '_')}_PASSWORD\`. Keep the tool on the Compose network and publish no port.`),
      ...vectors.map((tool) => `- **${tool.name}** (pgvector): \`postgresql://postgres:\${${passwordKey(tool)}}@${tool.name}:5432/postgres\`. Set \`${passwordKey(tool)}\` in \`.env\`; the first start creates the \`items\` table and its index.`),
    ].join('\n')}\n`,
  );
  for (const tool of [...valkeys, ...vectors]) ctx.log('info', `${tool.name}: compose service`);
}
