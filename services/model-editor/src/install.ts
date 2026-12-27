import type { Command } from 'commander';
import { CliError } from '../../../packages/core/src/errors';
import { commandFor } from './program.js';
import { call, print } from './transport.js';

// `genara install|uninstall|ls`: the plugins of the project, as npm handles the packages of one. A plugin is in the
// specification and renders, or it is not; there is no switch in between. install again with other options or another
// version changes the entry, as `npm install x@2` does.

/** One plugin as typed: namespace/name, with an optional @version. */
export type PluginSpec = { namespace: string; name: string; version?: string };

const PLUGIN = /^([a-z0-9][a-z0-9._-]*)\/([a-z0-9][a-z0-9._-]*)(?:@([^\s@]+))?$/i;

export function parsePluginSpec(value: string): PluginSpec {
  const match = PLUGIN.exec(value.trim());
  if (!match) throw new CliError('usage', `${value} is no plugin`, 'Name it as <namespace>/<name>[@<version>]: genara install genara/nestjs or genara/nestjs@0.13.0.');
  return { namespace: match[1]!, name: match[2]!, ...(match[3] ? { version: match[3] } : {}) };
}

const pluginPath = (project: string, plugin: PluginSpec): string =>
  `/project-service/${encodeURIComponent(project)}/plugins/${encodeURIComponent(plugin.namespace)}/${encodeURIComponent(plugin.name)}`;

type InstallOptions = {
  project: string;
  services?: string[];
  databases?: string[];
  cronJobs?: string[];
  tools?: string[];
  config?: unknown;
  serviceConfig?: unknown;
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The options as the API takes them: {"replicas": 2} means {"options": {"replicas": 2}}, which would else be dropped without a word. */
const wrapOptions = (config: unknown): unknown => (!isObject(config) || 'options' in config || 'rules' in config ? config : { options: config });

/** The body of an install: on, the version if one was named, and only the scope and options given. */
export function buildInstallBody(plugin: PluginSpec, options: Omit<InstallOptions, 'project'>): Record<string, unknown> {
  const body: Record<string, unknown> = { enabled: true };
  if (plugin.version) body.version = plugin.version;
  if (options.services) body.serviceIds = options.services;
  if (options.databases) body.databaseIds = options.databases;
  if (options.cronJobs) body.cronJobIds = options.cronJobs;
  if (options.tools) body.toolIds = options.tools;
  if (options.config !== undefined) body.config = wrapOptions(options.config);
  if (options.serviceConfig !== undefined) body.serviceConfig = isObject(options.serviceConfig) ? Object.fromEntries(Object.entries(options.serviceConfig).map(([id, config]) => [id, wrapOptions(config)])) : options.serviceConfig;
  return body;
}

async function askEach(plugins: string[], ask: (plugin: PluginSpec) => Promise<unknown>): Promise<void> {
  const specs = plugins.map(parsePluginSpec);
  const answers: unknown[] = [];
  for (const plugin of specs) answers.push(await ask(plugin));
  print(answers.length === 1 ? answers[0] : answers);
}

export const installPlugins = (plugins: string[], options: InstallOptions): Promise<void> =>
  askEach(plugins, (plugin) => call({ method: 'PATCH', path: pluginPath(options.project, plugin), body: buildInstallBody(plugin, options) }));

export const uninstallPlugins = (plugins: string[], project: string): Promise<void> => askEach(plugins, (plugin) => call({ method: 'DELETE', path: pluginPath(project, plugin) }));

export const listInstalled = async (project: string): Promise<void> => print(await call({ method: 'GET', path: `/project-service/${encodeURIComponent(project)}/plugins` }));

/** What the model has no place for: how the three commands behave, with examples. */
export function explainPluginCommands(program: Command): void {
  commandFor(program, ['install']).addHelpText(
    'after',
    `
A plugin installed again takes the version and the options named now; what is not named stays. Without a version the
latest is installed. Plugins it depends on come along. \`genara plugin list\` shows the catalog, \`genara plugin show <plugin>\`
the options --config takes.

Examples:
  genara install genara/nestjs
  genara install genara/nestjs@0.13.0 --services orders billing
  genara install genara/prisma --databases shop
  genara install genara/zod genara/swagger
  genara install genara/helm --config '{"replicas":2}'`,
  );
  commandFor(program, ['uninstall']).addHelpText('after', '\nThe files a plugin wrote go with the next render. Its settings are deleted too: installed again, it starts from the\ndefaults. Plugins that build on it are removed with it; the answer names them in alsoDisabled.\n\nExamples:\n  genara uninstall genara/swagger');
  commandFor(program, ['ls']).addHelpText('after', '\nExamples:\n  genara ls\n  genara ls --json');
}
