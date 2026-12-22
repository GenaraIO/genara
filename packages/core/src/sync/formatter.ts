import { formatChecksum, FormatCommandsError, readFormatCommands, type FormatCommand, type FormatSetup, type FormattedChangeSet } from '@genara-io/engine/sync';
import { CliError } from '../errors';
import { isTrusted, trust } from '../plugins/trust';

export type { FormatCommand, FormatSetup } from '@genara-io/engine/sync';

const FORMAT_TRUST_ID = 'format-command';

/** The format commands of a linked folder, and whether this computer has allowed exactly these. */
export function readFormatSetup(root: string): FormatSetup {
  let declared: FormatCommand[];
  try {
    declared = readFormatCommands(root);
  } catch (error) {
    if (error instanceof FormatCommandsError) throw new CliError('usage', error.message, error.hint);
    throw error;
  }
  return { declared, allowed: declared.length === 0 || isTrusted(FORMAT_TRUST_ID, formatChecksum(declared)) };
}

/** Remembers on this computer that exactly these commands may run; a changed command asks again. */
export const allowFormatCommands = (commands: FormatCommand[]): void => trust(FORMAT_TRUST_ID, formatChecksum(commands));

/** Why some synced files stayed unformatted: one line per missing formatter, the blocked commands, each failed command. */
export const formatHints = (result: Pick<FormattedChangeSet, 'missing' | 'blocked' | 'failures'>): string[] => [
  ...result.missing.map((entry) => `hint: ${entry.dir}/package.json declares ${entry.name}, but it is not installed; synced files stay unformatted until \`bun install\` runs there.`),
  ...(result.blocked ? ['hint: .genara/project.json names format commands this computer has not allowed; run `genara run` in a terminal to allow them, or pass --yes.'] : []),
  ...result.failures.map((failure) => `hint: format command ${failure}; those files stay unformatted.`),
];
