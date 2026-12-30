import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isYes, type Flags } from './output';

/** Where coding agents look for the skills of a project: Claude Code in .claude, the others in .agents (https://agentskills.io). */
export const SKILL_FILES = ['.claude/skills/genara/SKILL.md', '.agents/skills/genara/SKILL.md'];

// It only points at `genara guide`, so it stays true when genara is upgraded.
export const PROJECT_SKILL = `---
name: genara
description: This project is built with Genara. Its services, endpoints, data types, tables and connections are a model, and the code is rendered from it. Use before you add or change any of them, before you edit a generated file, and when a task names Genara or .genara/project.json.
---

# This project is built with Genara

Run \`genara guide\` in the project folder first and follow it. It prints the instructions of the installed version.

- Change the model first, then run \`genara pull\`. Do not write a route, a data type or a table by hand that the model can say.
- Write only the logic by hand. Your edits stay when the code is rendered again.
- When \`genara\` is missing, \`npm install -g @genara-io/cli\` installs it. Never run \`npx genara\`, an unrelated package.
`;

export type SkillFile = { file: string; state: 'written' | 'unchanged' | 'kept' };

/** Writes the skill into the project folder. A file with other content is kept, since someone may have edited it. */
export function installAgentSkill(root: string): SkillFile[] {
  return SKILL_FILES.map((file) => {
    const target = path.join(root, file);
    if (existsSync(target)) return { file, state: readFileSync(target, 'utf8') === PROJECT_SKILL ? 'unchanged' : 'kept' };
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, PROJECT_SKILL, 'utf8');
    return { file, state: 'written' };
  });
}

const STATE_TEXT: Record<SkillFile['state'], string> = {
  written: 'written',
  unchanged: 'there already',
  kept: 'kept, it has other content; delete it and run `genara guide --install` to replace it',
};

export const formatSkillFiles = (files: SkillFile[]): string[] => files.map(({ file, state }) => `${file}: ${STATE_TEXT[state]}`);

/**
 * Offers the skill after init and link: --yes installs it, `ask` asks, and without either one line names the command.
 * A folder that has every file is left alone.
 */
export async function offerAgentSkill(root: string, flags: Flags, ask?: (question: string) => Promise<boolean>): Promise<void> {
  if (SKILL_FILES.every((file) => existsSync(path.join(root, file)))) return;
  if (isYes(flags) || (await ask?.('Add a skill that tells coding agents (Claude Code and others) to use genara here? [Y/n] '))) {
    for (const line of formatSkillFiles(installAgentSkill(root))) console.log(line);
  } else if (!ask) {
    console.log('`genara guide --install` adds a skill that tells coding agents to use genara here.');
  }
}
