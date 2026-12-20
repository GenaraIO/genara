import { buildErrorPayload, type CliError } from '../../core/src/errors';
import { terminalWidth, wrapText } from './wrap';

export type Flags = Record<string, unknown>;

const isSet = (flags: Flags, name: string): boolean => flags[name] === true || flags[name] === 'true';

export const isJson = (flags: Flags): boolean => isSet(flags, 'json');
export const isQuiet = (flags: Flags): boolean => isSet(flags, 'quiet');
export const isYes = (flags: Flags): boolean => isSet(flags, 'yes');

/** Colour only on a terminal, and never with --no-color or NO_COLOR (https://no-color.org). */
export const isColor = (flags: Flags, stream: { isTTY?: boolean } = process.stdout, env: Record<string, string | undefined> = process.env): boolean =>
  !isSet(flags, 'no-color') && !env.NO_COLOR && stream.isTTY === true;

/** Progress lines written with console.log vanish under --json and --quiet; stdout keeps only results. */
let savedLog: typeof console.log | undefined;

export function applyOutputMode(flags: Flags): void {
  if (!isJson(flags) && !isQuiet(flags)) return;
  // A second call (a command that runs another one in-process) must not save the silenced console.log.
  if (savedLog !== undefined) return;
  savedLog = console.log;
  console.log = () => undefined;
  console.info = () => undefined;
  console.warn = () => undefined;
}

/** Forgets the saved console.log; for tests that silence and restore the console. */
export const resetOutputMode = (): void => {
  savedLog = undefined;
};

// Results go through the console.log that was in place before progress lines were silenced.
export const writeLine = (text: string): void => (savedLog ?? console.log)(text);

/**
 * The result as JSON under --json, else the text lines. --quiet drops the lines
 * unless they are the data asked for (`data: true`).
 */
export function printOutput(flags: Flags, result: unknown, lines: string[], options: { data?: boolean } = {}): void {
  if (isJson(flags)) return writeLine(JSON.stringify(result, null, 2));
  if (isQuiet(flags) && !options.data) return;
  if (lines.length > 0) writeLine(lines.join('\n'));
}

/** Writes the error for the caller (JSON line under --json) and returns the exit code to use. */
export function reportError(error: CliError, flags: Flags): number {
  if (isJson(flags)) process.stderr.write(`${JSON.stringify(buildErrorPayload(error))}\n`);
  else process.stderr.write(wrapText(`genara: ${error.message}\n${error.hint ? `hint: ${error.hint}\n` : ''}`, terminalWidth(process.stderr)));
  return error.exit;
}
