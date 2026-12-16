import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { CLI_COMMANDS } from '../cli-service/cli-commands';
import type { FlagValue } from '../../lib/cli/args';
import { parseInvocation } from '../../lib/cli/args';
import { classifyError, CliError, markCommandLine } from '../../lib/cli/errors';
import { COMMAND_SPECS, formatHelp } from '../../lib/cli/help';
import { applyOutputMode, reportError } from '../../lib/cli/output';
import { findBuiltServer, findNodeBinary, findServerEntry } from '../../lib/cli/server-process';

// The built web app where findBuiltServer finds it, or the dev server in the working tree.
function serve(flags: Record<string, FlagValue>): void {
  const port = String(flags.port ?? process.env.PORT ?? 3000);
  const host = String(flags.host ?? process.env.HOST ?? '127.0.0.1');
  const built = findBuiltServer();
  if (!built && !process.versions.bun) throw new CliError('usage', 'the web app is not installed', 'Run `npm install -g @genara-io/studio`, or set GENARA_APP_DIR to its folder.');
  const child = built
    ? spawn(findNodeBinary(), [findServerEntry(built)], { stdio: 'inherit', env: { ...process.env, PORT: port, HOSTNAME: host, GENARA_APP_DIR: dirname(built) } })
    : spawn('bunx', ['next', 'dev', '-H', host, '-p', port], { stdio: 'inherit' });
  child.on('exit', (code) => process.exit(code ?? 0));
}

// No command starts the Nest app or opens the database up front: init and render open it when they need it.
async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  let flags: Record<string, FlagValue> = { json: argv.includes('--json') };
  try {
    const names = ['serve', ...Object.keys(CLI_COMMANDS)];
    const invocation = parseInvocation(argv, COMMAND_SPECS, names);
    if (invocation.kind === 'help') {
      const text = formatHelp(invocation.topic, names);
      if (text === undefined) throw new CliError('unknown_command', `no help for "${invocation.topic}"`, 'Run `genara help` for all commands.');
      console.log(text);
      return;
    }
    flags = invocation.flags;
    applyOutputMode(flags);
    if (invocation.kind === 'serve') return serve(flags);
    markCommandLine();
    await CLI_COMMANDS[invocation.command]!(flags);
  } catch (error) {
    process.exitCode = reportError(classifyError(error), flags);
  }
}

void main();
