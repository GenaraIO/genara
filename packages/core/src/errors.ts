// Exit codes are part of the CLI contract; docs/CLI.md lists the same table.
export const EXIT = { ok: 0, error: 1, usage: 2, notLoggedIn: 3, conflict: 4, network: 5, wouldChange: 6 } as const;

const USAGE_CODES = new Set(['usage', 'unknown_command', 'unknown_option', 'missing_value', 'no_terminal']);

export const getExitCode = (code: string): number => {
  if (USAGE_CODES.has(code)) return EXIT.usage;
  if (code === 'not_logged_in') return EXIT.notLoggedIn;
  if (code === 'conflict') return EXIT.conflict;
  if (code === 'network') return EXIT.network;
  return EXIT.error;
};

/** An error the caller can act on: a stable code, a message, and a hint with the next step. */
export class CliError extends Error {
  readonly exit: number;
  /** The HTTP status of a refused request, when there was one. */
  readonly status?: number;
  /** How long the server asked to wait before trying again (its Retry-After header), when it said. */
  readonly retryAfterMs?: number;
  /** The answer of a refused request, for a caller that acts on its details (the plan of a refused delete). */
  readonly body?: unknown;

  constructor(
    readonly code: string,
    message: string,
    readonly hint?: string,
    details: { status?: number; retryAfterMs?: number; body?: unknown } = {},
  ) {
    super(message);
    this.name = 'CliError';
    this.exit = getExitCode(code);
    if (details.status !== undefined) this.status = details.status;
    if (details.retryAfterMs !== undefined) this.retryAfterMs = details.retryAfterMs;
    if (details.body !== undefined) this.body = details.body;
  }
}

// Whole seconds, as RFC 9110 allows beside an HTTP date; anything else is left to Date.parse.
const RETRY_AFTER_SECONDS = /^\d+$/;

/** The wait a Retry-After header asks for, in milliseconds; undefined when there is none or it is unreadable. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (value === null) return undefined;
  const text = value.trim();
  if (RETRY_AFTER_SECONDS.test(text)) return Number(text) * 1000;
  const date = Date.parse(text);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

// Node and Bun word a refused or unresolvable connection differently; both end up here.
const NETWORK_MESSAGE = /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|Unable to connect|ConnectionRefused|ConnectionClosed|is not reachable/i;

export const isNetworkText = (text: string): boolean => NETWORK_MESSAGE.test(text);

/** Turns any thrown value into a CliError; connection failures become code `network`. */
export function classifyError(error: unknown): CliError {
  if (error instanceof CliError) return error;
  const message = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error ? (error.cause as { code?: string; message?: string } | undefined) : undefined;
  if (isNetworkText(message) || isNetworkText(cause?.code ?? '') || isNetworkText(cause?.message ?? '')) {
    // Bun names the address it could not reach in `path`; Node's fetch names none.
    const url = (error as { path?: unknown } | null)?.path;
    const text = typeof url === 'string' && url !== '' ? `${url} is not reachable: ${message}` : message;
    return new CliError('network', text, 'Check the connection and the address (GENARA_API_BASE or a GENARA_*_URL).');
  }
  return new CliError('error', message);
}

export type ErrorPayload = { error: { code: string; message: string; hint: string | null } };

export const buildErrorPayload = (error: CliError): ErrorPayload => ({ error: { code: error.code, message: error.message, hint: error.hint ?? null } });

type CliMarker = { genaraCli?: boolean };

/** Set by the command-line entry; commands that touch the user's files and login refuse to run from the web app. */
export const markCommandLine = (): void => {
  (globalThis as CliMarker).genaraCli = true;
};

export function assertCommandLine(): void {
  if (!(globalThis as CliMarker).genaraCli) throw new CliError('usage', 'this command runs only from the command line');
}
