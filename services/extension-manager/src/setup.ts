import type { Command } from 'commander';
import { addGlobalOptions, globalWords, report as reportFailure } from '../../../packages/cli-kit/src/commander';
import { findExtensions } from '../../../packages/cli-kit/src/discovery';
import { formatOverview, main } from './dispatch.js';
import { registerGuide } from './guide.js';

/**
 * The dispatcher: `genara <words>` that are no command of its own run the extension that answers them, an executable
 * genara-<word> on the PATH (dispatch.ts). The help is the overview of the installed extensions; `help` is a command.
 */
export function setup(program: Command): void {
  registerGuide(program);
  addGlobalOptions(program);
  program.helpCommand(false);
  program.helpInformation = () => `${formatOverview(findExtensions())}\n`;
  program
    .argument('[words...]', 'the command words of an extension')
    .allowUnknownOption()
    .allowExcessArguments()
    .passThroughOptions()
    .action(async (words: string[]) => {
      process.exitCode = await main([...words, ...globalWords()]);
    });
}

/** A command failed: the message and hint, or a JSON line under --json; the exit code says what kind of failure. */
export const report = (error: unknown): number => reportFailure(error);
