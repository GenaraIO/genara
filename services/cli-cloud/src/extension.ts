import { assertCommandLine, CliError, EXIT, isNetworkText } from '../../../packages/core/src/errors';
import { buildFormatQuestion, readFlag, readList } from '../../../packages/cli-kit/src/flags';
import { isColor, isJson, printOutput, writeLine, type Flags } from '../../../packages/cli-kit/src/output';
import { formatProjectLines, runLink } from './link';
import { loginCommand } from './login';
import { publishCommand } from './publish';
import { assertNoConflicts, confirmFormatCommands, runOnce } from './run';
import { watchCommand } from './watch';

// The platform side of Genara: sign in, bind a folder to a platform project, pull its render, publish plugins.

export async function runLogin(flags: Flags): Promise<void> {
  assertCommandLine();
  const pat = typeof flags.pat === 'string' ? flags.pat : flags.pat === true;
  const result = await loginCommand(readFlag(flags, 'apiBase'), { pat, password: flags.password === true, logout: flags.logout === true });
  printOutput(flags, result, []);
}

export async function runLinkCommand(flags: Flags): Promise<void> {
  assertCommandLine();
  const list = flags.list === true || (isJson(flags) && readFlag(flags, 'project') === undefined);
  const result = await runLink(process.cwd(), { ref: readFlag(flags, 'project'), serviceIds: readList(flags, 'service') ?? [], list, color: isColor(flags) });
  if (!result.linked) printOutput(flags, result, result.projects.length > 0 ? formatProjectLines(result.projects) : ['no projects'], { data: true });
  else printOutput(flags, result, []);
}

export async function runRun(flags: Flags): Promise<void> {
  assertCommandLine();
  await confirmFormatCommands(process.cwd(), buildFormatQuestion(flags));
  const outcome = await runOnce(process.cwd());
  printOutput(flags, outcome, []);
  assertNoConflicts(outcome);
}

export async function runWatch(flags: Flags): Promise<void> {
  assertCommandLine();
  await confirmFormatCommands(process.cwd(), buildFormatQuestion(flags));
  await watchCommand(process.cwd(), { onPull: isJson(flags) ? (outcome) => writeLine(JSON.stringify({ event: 'pull', ...outcome })) : undefined });
}

export async function runPublish(flags: Flags): Promise<void> {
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
