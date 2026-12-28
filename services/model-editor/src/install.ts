import type { Command } from 'commander';
import { CliError } from '../../../packages/core/src/errors';
import { commandFor } from './program.js';
import { call, print } from './transport.js';

// `genara install|uninstall|ls`: the plugins of the project, as npm handles the packages of one. A plugin is in the
// specification and renders, or it is not; there is no switch in between. install again with other options or another
// version changes the entry, as `npm install x@2` does.

/** One plugin as typed: namespace/name, with an optional @version. */
export type PluginSpec = { namespace: string; name: string; version?: string };

// <namespace>/<name> of letters, digits, dots, dashes and underscores, then an optional @<version> without spaces.
const PLUGIN = /^([a-z0-9][a-z0-9._-]*)\/([a-z0-9][a-z0-9._-]*)(?:@([^\s@]+))?$/i;

export function parsePluginSpec(value: string): PluginSpec {
  const match = PLUGIN.exec(value.trim());
  if (!match) throw new CliError('usage', `${value} is no plugin`, 'Name it as <namespace>/<name>[@<version>]: genara install genara/nestjs or genara/nestjs@0.13.0.');
  return { namespace: match[1]!, name: match[2]!, ...(match[3] ? { version: match[3] } : {}) };
}

const listPath = (project: string): string => `/project-service/${encodeURIComponent(project)}/plugins`;

const pluginPath = (project: string, plugin: PluginSpec): string =>
  `${listPath(project)}/${encodeURIComponent(plugin.namespace)}/${encodeURIComponent(plugin.name)}`;

type InstallOptions = {
  project: string;
  services?: string[];
  databases?: string[];
  events?: string[];
  cronJobs?: string[];
  tools?: string[];
  config?: unknown;
  serviceConfig?: unknown;
};

/** An element a plugin applies to, as the API takes and gives it; the id may be typed as a name. */
type Element = { type: string; id: string; config?: unknown };
type Installation = { pluginPath?: string; appliesTo?: Element[]; alsoEnabled?: string[] };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The options as the API takes them: {"replicas": 2} means {"options": {"replicas": 2}}, which would else be dropped without a word. */
const wrapOptions = (config: unknown): unknown => (!isObject(config) || 'options' in config || 'rules' in config ? config : { options: config });

/** The version and the options of an install, only what was named. */
export const buildInstallBody = (plugin: PluginSpec, { config }: Pick<InstallOptions, 'config'>): Record<string, unknown> => ({
  ...(plugin.version ? { version: plugin.version } : {}),
  ...(config === undefined ? {} : { config: wrapOptions(config) }),
});

/** The elements named on the command line, by type; a type nobody named is absent. */
function listNamed(options: Omit<InstallOptions, 'project'>): Map<string, Element[]> {
  const typed = { service: options.services, database: options.databases, event: options.events, cronJob: options.cronJobs, externalTool: options.tools };
  return new Map(Object.entries(typed).flatMap(([type, ids]) => (ids ? [[type, ids.map((id) => ({ type, id }))]] : [])));
}

/** The whole list the plugin then applies to: a named type is replaced, any other stays; the options of a service come last, where they win. */
export function mergeElements(current: Element[], options: Omit<InstallOptions, 'project'>): Element[] | undefined {
  const named = listNamed(options);
  const configs = isObject(options.serviceConfig) ? Object.entries(options.serviceConfig) : [];
  if (named.size === 0 && configs.length === 0) return undefined;
  return [...current.filter(({ type }) => !named.has(type)), ...[...named.values()].flat(), ...configs.map(([id, config]) => ({ type: 'service', id, config: wrapOptions(config) }))];
}

async function installPlugin(plugin: PluginSpec, { project, ...options }: InstallOptions): Promise<unknown> {
  const path = pluginPath(project, plugin);
  const body = buildInstallBody(plugin, options);
  const patch = (more: Record<string, unknown> = {}): Promise<unknown> => call({ method: 'PATCH', path, body: { ...body, ...more } });
  if (mergeElements([], options) === undefined) return patch();
  // A type nobody named keeps what it has; on a new plugin that is what the server gives it.
  const rows = await call({ method: 'GET', path: listPath(project) });
  const known = (Array.isArray(rows) ? (rows as Installation[]) : []).find(({ pluginPath: id }) => id === `${plugin.namespace}/${plugin.name}`);
  const installed = known ?? ((await patch()) as Installation | null);
  const answer = await patch({ appliesTo: mergeElements(installed?.appliesTo ?? [], options) });
  return !known && installed?.alsoEnabled && isObject(answer) ? { ...answer, alsoEnabled: installed.alsoEnabled } : answer;
}

async function askEach(plugins: string[], ask: (plugin: PluginSpec) => Promise<unknown>): Promise<void> {
  const specs = plugins.map(parsePluginSpec);
  const answers: unknown[] = [];
  for (const plugin of specs) answers.push(await ask(plugin));
  print(answers.length === 1 ? answers[0] : answers);
}

export const installPlugins = (plugins: string[], options: InstallOptions): Promise<void> => askEach(plugins, (plugin) => installPlugin(plugin, options));

export const uninstallPlugins = (plugins: string[], project: string): Promise<void> => askEach(plugins, (plugin) => call({ method: 'DELETE', path: pluginPath(project, plugin) }));

export const listInstalled = async (project: string): Promise<void> => print(await call({ method: 'GET', path: listPath(project) }));

/** What the model has no place for: how the three commands behave, with examples. */
export function explainPluginCommands(program: Command): void {
  commandFor(program, ['install']).addHelpText(
    'after',
    `
A plugin installed again takes the version and the options named now; what is not named stays. Without a version the
latest is installed. Plugins it depends on come along. \`genara plugin list\` shows the catalog, \`genara plugin show <plugin>\`
the options --config takes.

A plugin applies to the services, databases, events, cron jobs or tools it is given. A new one gets every element it can
take; --services, --databases, --events, --cron-jobs and --tools name them instead. A flag replaces the whole list of
its kind, the other kinds stay.

Examples:
  genara install genara/nestjs
  genara install genara/nestjs@0.13.0 --services orders billing
  genara install genara/prisma --databases shop
  genara install genara/nats --events OrderPlaced
  genara install genara/zod genara/swagger
  genara install genara/helm --config '{"replicas":2}'`,
  );
  commandFor(program, ['uninstall']).addHelpText('after', '\nThe files a plugin wrote go with the next render. Its settings are deleted too: installed again, it starts from the\ndefaults. Plugins that build on it are removed with it; the answer names them in alsoDisabled.\n\nExamples:\n  genara uninstall genara/swagger');
  commandFor(program, ['ls']).addHelpText('after', '\nExamples:\n  genara ls\n  genara ls --json');
}
