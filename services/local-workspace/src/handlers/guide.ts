import type { GuideArgs } from '../types.js';
import guideText from '../../../../skills/genara/SKILL.md' with { type: 'text' };

/** `guide`: print how a coding agent builds with Genara (skills/genara/SKILL.md) */
export async function guide(args: GuideArgs): Promise<void> {
  void args;
  process.stdout.write(guideText);
}
