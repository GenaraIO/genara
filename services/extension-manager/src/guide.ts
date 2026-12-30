import type { Command } from 'commander';
import { formatSkillFiles, installAgentSkill } from '../../../packages/cli-kit/src/agent-skill';
import { currentFlags } from '../../../packages/cli-kit/src/commander';
import { printOutput } from '../../../packages/cli-kit/src/output';
import { findProjectRoot } from '../../../packages/core/src/config';
import { CliError } from '../../../packages/core/src/errors';
import guideText from '../../../skills/genara/SKILL.md' with { type: 'text' };

export const GUIDE_SUMMARY = 'how a coding agent builds with Genara; --install adds a skill to the project';

export function runGuide(options: { install?: boolean }, cwd = process.cwd()): void {
  if (!options.install) return void process.stdout.write(guideText);
  // Never outside a project: in the home folder the skill would hold for every project of the user.
  const root = findProjectRoot(cwd);
  if (!root) throw new CliError('not_linked', 'no project folder here or above', 'Run it in a project folder: `genara init` makes a local one, `genara link` binds one to a platform project.');
  const files = installAgentSkill(root);
  printOutput(currentFlags(), { folder: root, files }, formatSkillFiles(files));
}

/** The core answers `guide` itself, so it is there without local-workspace, also for projects of the platform. */
export function registerGuide(program: Command): void {
  program
    .command('guide')
    .description(GUIDE_SUMMARY)
    .option('--install', 'write a skill into .claude/skills and .agents/skills of the project that points agents at this guide')
    .addHelpText('after', '\nPrints the Agent Skill of Genara: the commands that model, render and change a project, in the order they are needed.\nWith --install the project gets a short skill that sends coding agents to `genara guide`. A file that is there stays.\n\nExamples:\n  genara guide\n  genara guide --install')
    .action((options: { install?: boolean }) => runGuide(options));
}
