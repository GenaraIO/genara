import { createInterface } from 'node:readline/promises';
import { formatSyncResult, formatWarnings, putWarningsFirst, renderCommand, syncRenderCommand } from '../../lib/cli/commands/render';
import { publishCommand } from '../../lib/cli/commands/publish';
import { pluginPackCommand, pluginTrustCommand } from '../../lib/cli/commands/plugin-archive';
import { pluginDevCommand } from '../../lib/cli/commands/plugin';
import { formatProjectLines, runLink } from '../../lib/cli/commands/link';
import { loginCommand } from '../../lib/cli/commands/login';
import { assertNoConflicts, confirmFormatCommands, runOnce } from '../../lib/cli/commands/run';
import { watchCommand } from '../../lib/cli/commands/watch';
import { runResourceCommand } from '../../lib/cli/commands/resources';
import { RESOURCES, VERBS } from '../../lib/cli/resources';
import { openResourceLink } from './resource-api';
import { assertCommandLine, CliError, isNetworkText } from '../../lib/cli/errors';
import { isColor, isJson, isYes, printOutput, writeLine, type Flags } from '../../lib/cli/output';
import type { FormatCommand } from '../../lib/cli/formatter';
import { assertTerminal, hasTerminal } from '../../lib/cli/prompt';
import { initProjectForCommand, renderProjectForCommand } from './render-project';

// A flag as typed (`--catalog-dir`) or as a field name (`catalogDir`); a bare flag is true.
const readFlag = (flags: Flags, name: string): string | undefined => {
  // Each capital letter becomes a dash and its lowercase form: catalogDir -> catalog-dir.
  const dashed = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  const value = flags[name] ?? flags[dashed];
  return typeof value === 'string' ? value : undefined;
};

const readList = (flags: Flags, name: string): string[] | undefined => {
  // Same dashing as readFlag: serviceIds -> service-ids.
  const value = flags[name] ?? flags[name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)];
  if (Array.isArray(value)) return value.map(String);
  return typeof value === 'string' ? value.split(',').map((entry) => entry.trim()).filter(Boolean) : undefined;
};

async function askYesNo(question: string): Promise<boolean> {
  assertTerminal('Pass --yes to accept without asking.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    // Accepts y or yes in any case; anything else, including an empty line, is a no.
    return /^y(es)?$/i.test((await rl.question(question)).trim());
  } finally {
    rl.close();
  }
}

// --yes allows without a question; with --json or without a terminal nobody can answer, so the commands stay blocked.
const buildFormatQuestion = (flags: Flags): ((commands: FormatCommand[]) => Promise<boolean>) | undefined => {
  if (isYes(flags)) return async () => true;
  if (isJson(flags) || !hasTerminal()) return undefined;
  return async (commands) => {
    console.log('.genara/project.json wants to format synced files with:');
    for (const { files, command } of commands) console.log(`  ${files}: ${command.join(' ')}`);
    console.log('  these programs run on this machine with your rights');
    return askYesNo('Allow them? [y/N] ');
  };
};

// A merge that left .rej files is a conflict; every other failed render is a plain error.
const buildRenderError = (result: { conflicts?: string[]; errors?: string[] }): CliError =>
  result.conflicts && result.conflicts.length > 0
    ? new CliError('conflict', `${result.conflicts.length} file(s) conflict; see the .rej files next to them`, 'Merge each .rej by hand, delete it, then render again.')
    : new CliError('render_failed', (result.errors ?? []).join('; ') || 'render failed', 'See the messages above.');

async function runInit(flags: Flags): Promise<void> {
  const name = readFlag(flags, 'name') ?? 'new-project';
  const project = await initProjectForCommand(name, readFlag(flags, 'folder'));
  printOutput(flags, project, [`Created project ${project.name} in ${project.folder}`]);
}

async function runLinkCommand(flags: Flags): Promise<void> {
  assertCommandLine();
  const list = flags.list === true || (isJson(flags) && readFlag(flags, 'projectId') === undefined);
  const result = await runLink(process.cwd(), { ref: readFlag(flags, 'projectId'), serviceIds: readList(flags, 'serviceIds') ?? [], list, color: isColor(flags) });
  if (!result.linked) printOutput(flags, result, result.projects.length > 0 ? formatProjectLines(result.projects) : ['no projects'], { data: true });
  else printOutput(flags, result, []);
}

async function runLogin(flags: Flags): Promise<void> {
  assertCommandLine();
  const pat = typeof flags.pat === 'string' ? flags.pat : flags.pat === true;
  const result = await loginCommand(readFlag(flags, 'apiBase'), { pat, password: flags.password === true, logout: flags.logout === true });
  printOutput(flags, result, []);
}

async function runPluginDev(flags: Flags): Promise<void> {
  if (!process.versions.bun) throw new CliError('usage', 'plugin dev runs under bun only', 'Install bun and run `bunx @genara-io/cli plugin dev`.');
  const port = Number(readFlag(flags, 'port') ?? 4000);
  const preview = pluginDevCommand(process.cwd(), readFlag(flags, 'dir') ?? '.', { with: readList(flags, 'with') ?? [], port });
  console.log(`preview: ${preview.url} (ctrl-c to stop)`);
  await new Promise<void>((resolve) => {
    process.once('SIGINT', () => {
      preview.stop();
      resolve();
    });
  });
}

async function runPluginPack(flags: Flags): Promise<void> {
  const result = await pluginPackCommand(readFlag(flags, 'dir') ?? '.', readFlag(flags, 'out'));
  printOutput(flags, result, [`packed ${result.id}@${result.version} as ${result.pin} -> ${result.file}`]);
}

async function runPluginTrust(flags: Flags): Promise<void> {
  const file = readFlag(flags, 'archive');
  if (!file) throw new CliError('usage', 'plugin trust needs an archive file', 'Run `genara plugin trust <archive>`.');
  const assumeYes = isYes(flags);
  const result = await pluginTrustCommand(file, async (summary) => {
    if (assumeYes) return true;
    if (isJson(flags)) throw new CliError('usage', 'plugin trust cannot ask a question under --json', 'Review the archive first, then pass --yes.');
    console.log(`${summary.id}@${summary.version} by ${summary.vendor}, ${summary.pin}`);
    console.log(`  writes: ${summary.ownedPaths.join(', ') || 'nothing declared'}`);
    console.log('  the program runs on this machine with your rights and is not reviewed by Genara');
    return askYesNo('Trust this plugin? [y/N] ');
  });
  printOutput(flags, result, [result.trusted ? (result.alreadyTrusted ? `${result.id}@${result.version} is already trusted (${result.pin})` : 'trusted') : 'not trusted']);
  if (!result.trusted) throw new CliError('declined', 'plugin not trusted');
}

async function runPublish(flags: Flags): Promise<void> {
  const result = await publishCommand(readFlag(flags, 'catalogDir') ?? readFlag(flags, 'dir') ?? 'plugins');
  printOutput(flags, result, [
    `publishing from ${result.root} to ${result.registry ?? 'no registry'}`,
    ...result.published.map((entry) => `  published ${entry}`),
    ...result.unchanged.map((entry) => `  unchanged ${entry}`),
    ...result.failed.map((entry) => `  failed    ${entry}`),
  ]);
  if (!result.ok) {
    const unreachable = result.failed.some(isNetworkText);
    throw new CliError(unreachable ? 'network' : 'publish_failed', `${result.failed.length} plugin(s) did not publish`, unreachable ? 'Check GENARA_REGISTRY_URL and the connection.' : 'See the failed lines above for each reason.');
  }
}

async function runRender(flags: Flags): Promise<void> {
  const project = readFlag(flags, 'project');
  const archives = readList(flags, 'archive');
  const services = readList(flags, 'services');
  if (project) {
    const result = putWarningsFirst(await renderProjectForCommand(project, { pluginsDir: readFlag(flags, 'plugins'), archives, services, dryRun: flags.plan === true }));
    printOutput(flags, result, [...formatWarnings(result.warnings), ...formatSyncResult(result), `folder: ${result.folder}`]);
    if (!result.ok) throw buildRenderError(result);
    return;
  }
  const spec = readFlag(flags, 'spec');
  const into = readFlag(flags, 'into');
  const out = readFlag(flags, 'out');
  if (!spec || (!into && !out)) throw new CliError('usage', 'render needs --project <slug>, or --spec <file> with --out <empty dir> or --into <folder>', 'See `genara render --help`.');
  const options = { spec, plugins: readFlag(flags, 'plugins'), archives, services };
  if (into) {
    const result = putWarningsFirst(await syncRenderCommand({ ...options, into }));
    printOutput(flags, result, [...formatWarnings(result.warnings), ...formatSyncResult(result)]);
    if (!result.ok) throw buildRenderError(result);
    return;
  }
  const result = putWarningsFirst(await renderCommand({ ...options, out: out! }));
  printOutput(flags, result, [...formatWarnings(result.warnings), ...result.messages, ...Object.entries(result.logs).flatMap(([id, log]) => log.map((line) => `${id}: ${line}`)), ...result.errors.map((error) => `error: ${error}`), `rendered ${result.files} file(s) into ${out}`]);
  if (!result.ok) throw buildRenderError(result);
}

async function runRun(flags: Flags): Promise<void> {
  assertCommandLine();
  await confirmFormatCommands(process.cwd(), buildFormatQuestion(flags));
  const outcome = await runOnce(process.cwd());
  printOutput(flags, outcome, []);
  assertNoConflicts(outcome);
}

async function runWatch(flags: Flags): Promise<void> {
  assertCommandLine();
  await confirmFormatCommands(process.cwd(), buildFormatQuestion(flags));
  await watchCommand(process.cwd(), { onPull: isJson(flags) ? (outcome) => writeLine(JSON.stringify({ event: 'pull', ...outcome })) : undefined });
}

// `genara <noun> <verb>` for every resource: one link to the project API per command, closed when it ends.
const RESOURCE_COMMANDS: Record<string, (flags: Flags) => Promise<void>> = Object.fromEntries(
  RESOURCES.flatMap((resource) =>
    VERBS.map((verb) => [
      `${resource.noun} ${verb}`,
      async (flags: Flags) => {
        const link = await openResourceLink();
        try {
          await runResourceCommand(resource, verb, flags, { call: link.call });
        } finally {
          link.close();
        }
      },
    ]),
  ),
);

/** Every command word of the command line and what runs it; none of them needs the Nest app. */
export const CLI_COMMANDS: Record<string, (flags: Flags) => Promise<void>> = {
  init: runInit,
  link: runLinkCommand,
  login: runLogin,
  'plugin dev': runPluginDev,
  'plugin pack': runPluginPack,
  'plugin trust': runPluginTrust,
  publish: runPublish,
  render: runRender,
  run: runRun,
  watch: runWatch,
  ...RESOURCE_COMMANDS,
};
