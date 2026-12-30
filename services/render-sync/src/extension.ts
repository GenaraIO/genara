import { assertCommandLine, CliError, EXIT } from '../../../packages/core/src/errors';
import { offerAgentSkill } from '../../../packages/cli-kit/src/agent-skill';
import { askYesNo, buildFormatQuestion, readFlag, readList } from '../../../packages/cli-kit/src/flags';
import { isColor, isJson, printOutput, writeLine, type Flags } from '../../../packages/cli-kit/src/output';
import { formatProjectLines, runLink } from './link';
import { loginCommand } from './login';
import { assertNoConflicts, confirmFormatCommands, findPullRoot, pickPlanExit, pullOnce } from './run';
import { watchCommand } from './watch';

// The renders of a platform project in a folder: sign in, bind the folder to the project, pull its render.

export async function runLogin(flags: Flags): Promise<void> {
  assertCommandLine();
  const pat = typeof flags.pat === 'string' ? flags.pat : flags.pat === true;
  const result = await loginCommand(readFlag(flags, 'apiBase'), { pat, password: flags.password === true, logout: flags.logout === true });
  printOutput(flags, result, []);
}

export async function runLinkCommand(flags: Flags): Promise<void> {
  assertCommandLine();
  const move = flags.move === true;
  const list = flags.list === true || (isJson(flags) && !move && readFlag(flags, 'project') === undefined);
  const result = await runLink(process.cwd(), { ref: readFlag(flags, 'project'), serviceIds: readList(flags, 'service') ?? [], list, color: isColor(flags), move, slug: readFlag(flags, 'slug'), organization: readFlag(flags, 'organization'), silent: isJson(flags) });
  if (!result.linked) printOutput(flags, result, result.projects.length > 0 ? formatProjectLines(result.projects) : ['no projects'], { data: true });
  else {
    printOutput(flags, result, []);
    // Only the picker asks: `genara link <project>` never asks a question, and the picker needed a terminal already.
    const picked = readFlag(flags, 'project') === undefined;
    await offerAgentSkill(process.cwd(), flags, picked ? (question) => askYesNo(question, true) : undefined);
  }
}

export async function runPull(flags: Flags): Promise<void> {
  assertCommandLine();
  const root = findPullRoot();
  await confirmFormatCommands(root, buildFormatQuestion(flags));
  const outcome = await pullOnce(root, { dryRun: flags.dryRun === true });
  printOutput(flags, outcome, []);
  // A dry run leaves no conflict behind, so it fails for none: its exit code says whether there is something to pull.
  if (outcome.dryRun) process.exitCode = pickPlanExit(outcome);
  else assertNoConflicts(outcome);
}

export async function runWatch(flags: Flags): Promise<void> {
  assertCommandLine();
  const root = findPullRoot();
  await confirmFormatCommands(root, buildFormatQuestion(flags));
  await watchCommand(root, { onPull: isJson(flags) ? (outcome) => writeLine(JSON.stringify({ event: 'pull', ...outcome })) : undefined });
}
