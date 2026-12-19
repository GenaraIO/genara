import { createInterface } from 'node:readline/promises';
import type { FormatCommand } from '../../core/src/sync/formatter';
import { isJson, isYes, type Flags } from './output';
import { assertTerminal, hasTerminal } from './prompt';

// A flag as typed (`--catalog-dir`) or as a field name (`catalogDir`): each capital becomes a dash and its lowercase form.
const readRaw = (flags: Flags, name: string): unknown => flags[name] ?? flags[name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)];

/** A text flag; a bare flag (true) is no text. */
export const readFlag = (flags: Flags, name: string): string | undefined => {
  const value = readRaw(flags, name);
  return typeof value === 'string' ? value : undefined;
};

export const readList = (flags: Flags, name: string): string[] | undefined => {
  const value = readRaw(flags, name);
  if (Array.isArray(value)) return value.map(String);
  return typeof value === 'string' ? value.split(',').map((entry) => entry.trim()).filter(Boolean) : undefined;
};

export async function askYesNo(question: string): Promise<boolean> {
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
export const buildFormatQuestion = (flags: Flags): ((commands: FormatCommand[]) => Promise<boolean>) | undefined => {
  if (isYes(flags)) return async () => true;
  if (isJson(flags) || !hasTerminal()) return undefined;
  return async (commands) => {
    console.log('.genara/project.json wants to format synced files with:');
    for (const { files, command } of commands) console.log(`  ${files}: ${command.join(' ')}`);
    console.log('  these programs run on this machine with your rights');
    return askYesNo('Allow them? [y/N] ');
  };
};
