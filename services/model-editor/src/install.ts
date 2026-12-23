import type { Command } from 'commander';
import { CliError } from '../../../packages/core/src/errors';
import { commandFor, parseJson } from './program.js';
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

/** The body of an install: on, the version if one was named, and only the scope and options given. */
export function buildInstallBody(plugin: PluginSpec, options: Omit<InstallOptions, 'project'>): Record<string, unknown> {
  const body: Record<string, unknown> = { enabled: true };
  if (plugin.version) body.version = plugin.version;
  if (options.services) body.serviceIds = options.services;
  if (options.databases) body.databaseIds = options.databases;
  if (options.cronJobs) body.cronJobIds = options.cronJobs;
  if (options.tools) body.toolIds = options.tools;
  if (options.config !== undefined) body.config = options.config;
  if (options.serviceConfig !== undefined) body.serviceConfig = options.serviceConfig;
  return body;
}

export function registerPluginCommands(program: Command): void {
  commandFor(program, ['install'])
    .description('install plugins in the project, or change the version, scope or options of installed ones')
    .addHelpText(
      'after',
      `
A plugin installed again takes the version and the options named now; what is not named stays. Without a version the
latest is installed. Plugins it depends on come along. \`genara plugin list\` shows the catalog.

Examples:
  genara install genara/nestjs
  genara install genara/nestjs@0.13.0 --services orders billing
  genara install genara/prisma --databases shop
  genara install genara/zod genara/swagger`,
    )
    .argument('<plugins...>', 'the plugins as <namespace>/<name>[@<version>]')
    .requiredOption('--project <value>', 'the project: its id, slug or name')
    .option('--services <value...>', 'ids or names of the services the plugin renders')
    .option('--databases <value...>', 'ids or names of the databases the plugin renders; empty for all')
    .option('--cron-jobs <value...>', 'ids of the cron jobs the plugin renders; empty for all')
    .option('--tools <value...>', 'ids of the external tools the plugin renders; empty for all')
    .option('--config <json>', 'plugin options, as JSON', parseJson)
    .option('--service-config <json>', 'plugin options per service, as JSON: {"<service id>": {...}}', parseJson)
    .action(async (plugins: string[], options: InstallOptions) => {
      const specs = plugins.map(parsePluginSpec);
      const answers: unknown[] = [];
      for (const plugin of specs) answers.push(await call({ method: 'PATCH', path: pluginPath(options.project, plugin), body: buildInstallBody(plugin, options) }));
      print(answers.length === 1 ? answers[0] : answers);
    });

  commandFor(program, ['uninstall'])
    .description('remove plugins from the project')
    .addHelpText('after', '\nThe files a plugin wrote go with the next render. Plugins that build on it stay installed, switched off.\n\nExamples:\n  genara uninstall genara/swagger')
    .argument('<plugins...>', 'the plugins as <namespace>/<name>')
    .requiredOption('--project <value>', 'the project: its id, slug or name')
    .action(async (plugins: string[], options: { project: string }) => {
      const specs = plugins.map(parsePluginSpec);
      const answers: unknown[] = [];
      for (const plugin of specs) answers.push(await call({ method: 'DELETE', path: pluginPath(options.project, plugin) }));
      print(answers.length === 1 ? answers[0] : answers);
    });

  commandFor(program, ['ls'])
    .description('list the plugins installed in the project, with version and scope')
    .addHelpText('after', '\nExamples:\n  genara ls\n  genara ls --json')
    .requiredOption('--project <value>', 'the project: its id, slug or name')
    .action(async (options: { project: string }) => {
      print(await call({ method: 'GET', path: `/project-service/${encodeURIComponent(options.project)}/plugins` }));
    });
}
