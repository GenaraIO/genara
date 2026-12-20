import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Pulls once, then again for every change the server announces.
// Deliberately not a file watcher. The trigger is a specification change on genara.io, not a local edit.
let streamBehaviour: (onTick: () => void, signal?: AbortSignal) => Promise<void> = async () => undefined;

const streamChanges = mock(async (_c: unknown, _p: string, onTick: () => void, signal?: AbortSignal) =>
  streamBehaviour(onTick, signal),
);

const env = { ...process.env };
const watch = await import('../src/watch');
const { writeProjectState } = await import('../../../packages/core/src/config');

const runOnce = mock(async () => ({ changed: 1, written: [], deleted: [], merged: [], conflicts: [] }));

const roots: string[] = [];
const freshRoot = () => {
  const root = mkdtempSync(path.join(tmpdir(), 'genara-watch-'));
  writeProjectState(root, { projectId: 'p-1' });
  roots.push(root);
  return root;
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs the loop for a while, then stops it: it ends on SIGINT, and emitting that calls the listener the
// module registered without signalling the test runner itself.
const runFor = async (ms: number, options: Parameters<typeof watch.watchCommand>[1] = {}) => {
  const running = watch.watchCommand(freshRoot(), { pull: runOnce, stream: streamChanges as never, describe: async () => 'Shop (shop)', ...options });
  await wait(ms);
  process.emit('SIGINT');
  await running;
};

// Stays open until the loop aborts it, like a stream that is still connected.
const openUntilAborted = (onTick: () => void, signal?: AbortSignal) =>
  new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve()));

beforeEach(() => {
  process.env.GENARA_PAT = 'genara_pat_test';
  runOnce.mockClear();
  streamChanges.mockClear();
  streamBehaviour = openUntilAborted;
});

afterEach(() => {
  process.env = { ...env };
  process.removeAllListeners('SIGINT');
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('backoffAfter', () => {
  it('doubles from the base and stops at the cap', () => {
    expect(watch.backoffAfter(0, 5000)).toBe(10_000);
    expect(watch.backoffAfter(10_000, 5000)).toBe(20_000);
    expect(watch.backoffAfter(60_000, 5000)).toBe(watch.MAX_BACKOFF_MS);
    expect(watch.backoffAfter(watch.MAX_BACKOFF_MS, 5000)).toBe(watch.MAX_BACKOFF_MS);
  });

  it('caps at two minutes', () => {
    expect(watch.MAX_BACKOFF_MS).toBe(120_000);
  });
});

describe('watchCommand', () => {
  it('pulls once at the start and listens on the change stream', async () => {
    await runFor(50);

    expect(runOnce).toHaveBeenCalledTimes(1);
    expect(streamChanges.mock.calls[0]?.[1]).toBe('p-1');
  });

  it('pulls again after a tick, once for a burst of them', async () => {
    streamBehaviour = async (onTick, signal) => {
      onTick();
      onTick();
      onTick();
      await openUntilAborted(onTick, signal);
    };

    await runFor(watch.DEBOUNCE_MS + 150);

    expect(runOnce).toHaveBeenCalledTimes(2);
  });

  it('reconnects at once when the server ends the stream', async () => {
    let connections = 0;
    streamBehaviour = async (onTick, signal) => {
      connections += 1;
      if (connections < 3) return;
      await openUntilAborted(onTick, signal);
    };

    await runFor(100);

    expect(streamChanges.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  // The stream failing must not end the watch: it is a long-running command.
  it('survives a failing stream, logs it and goes on', async () => {
    streamBehaviour = async () => {
      throw new Error('change stream failed (503)');
    };

    await expect(runFor(50)).resolves.toBeUndefined();
    expect(streamChanges).toHaveBeenCalled();
  });

  it('hands every pull to the caller', async () => {
    const seen: number[] = [];

    await runFor(50, { onPull: (outcome) => void seen.push(outcome.changed) });

    expect(seen).toEqual([1]);
  });

  it('keeps going when a pull fails', async () => {
    runOnce.mockRejectedValueOnce(new Error('sync failed (500)'));

    await expect(runFor(50)).resolves.toBeUndefined();
  });

  // The change is not lost: the failed pull runs again until it goes through.
  it('retries a failed pull after the backoff and reports the stale window', async () => {
    const { CliError } = await import('../../../packages/core/src/errors');
    runOnce.mockRejectedValueOnce(new CliError('http_error', 'sync failed (500): x'));
    const lines: string[] = [];
    const realLog = console.log;
    const realError = console.error;
    console.log = (line: unknown) => void lines.push(String(line));
    console.error = (line: unknown) => void lines.push(String(line));
    try {
      await runFor(80, { retryBaseMs: 10 });
    } finally {
      console.log = realLog;
      console.error = realError;
    }

    expect(runOnce).toHaveBeenCalledTimes(2);
    expect(lines.find((line) => line.includes('stale since'))).toMatch(/^ {2}stale since \d\d:\d\d:\d\d — retrying in 1s$/);
    expect(lines.find((line) => line.includes('caught up'))).toMatch(/^ {2}caught up \(stale since \d\d:\d\d:\d\d\)$/);
  });

  it('waits what a 429 asked for, never less than a second', async () => {
    const { CliError } = await import('../../../packages/core/src/errors');
    runOnce.mockRejectedValueOnce(new CliError('http_error', 'sync failed (429): x', undefined, { status: 429, retryAfterMs: 5 }));
    runOnce.mockRejectedValueOnce(new CliError('http_error', 'sync failed (429): x', undefined, { status: 429, retryAfterMs: 60_000 }));

    await runFor(1150, { retryBaseMs: 10 });

    // The first retry ran after the one-second floor; the second, asked to wait a minute, did not run.
    expect(runOnce).toHaveBeenCalledTimes(2);
  });

  it('lets a new change replace a pending retry', async () => {
    runOnce.mockRejectedValueOnce(new Error('sync failed (500)'));
    streamBehaviour = async (onTick, signal) => {
      setTimeout(onTick, 20);
      await openUntilAborted(onTick, signal);
    };

    await runFor(400, { retryBaseMs: 300 });

    // The first pull failed, the tick pulled at ~320 ms, and the retry due at ~300 ms was replaced by it.
    expect(runOnce).toHaveBeenCalledTimes(2);
  });
});

describe('pullRetryAfter', () => {
  it('takes the server wait, floors it at a second, else doubles from the base up to the cap', async () => {
    const { CliError } = await import('../../../packages/core/src/errors');
    expect(watch.pullRetryAfter(new CliError('http_error', 'x', undefined, { retryAfterMs: 30_000 }), 0, 5000)).toBe(30_000);
    expect(watch.pullRetryAfter(new CliError('http_error', 'x', undefined, { retryAfterMs: 0 }), 0, 5000)).toBe(1000);
    expect(watch.pullRetryAfter(new Error('x'), 0, 5000)).toBe(5000);
    expect(watch.pullRetryAfter(new Error('x'), 5000, 5000)).toBe(10_000);
    expect(watch.pullRetryAfter(new Error('x'), 100_000, 5000)).toBe(watch.MAX_BACKOFF_MS);
  });
});

describe('describeProject', () => {
  const credentials = { apiBase: 'https://x', pat: 'genara_pat_ci' };
  const answer = (body: unknown, status = 200) => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    return () => {
      globalThis.fetch = realFetch;
    };
  };

  it('names the project and its slug', async () => {
    const restore = answer({ id: 'p-1', name: 'Shop', slug: 'shop' });
    try {
      expect(await watch.describeProject(credentials, 'p-1')).toBe('Shop (shop)');
    } finally {
      restore();
    }
  });

  it('names it once when the slug equals the name or is missing', async () => {
    let restore = answer({ id: 'p-1', name: 'shop', slug: 'shop' });
    try {
      expect(await watch.describeProject(credentials, 'p-1')).toBe('shop');
    } finally {
      restore();
    }
    restore = answer({ id: 'p-1', name: 'Shop' });
    try {
      expect(await watch.describeProject(credentials, 'p-1')).toBe('Shop');
    } finally {
      restore();
    }
  });

  it('falls back to the id when the platform does not answer', async () => {
    const restore = answer({}, 503);
    try {
      expect(await watch.describeProject(credentials, 'p-1')).toBe('project p-1');
    } finally {
      restore();
    }
  });
});

describe('watchCommand start line', () => {
  it('shows the project name, not the id', async () => {
    const log = mock((..._args: unknown[]) => undefined);
    const realLog = console.log;
    console.log = log;
    try {
      await runFor(20);
    } finally {
      console.log = realLog;
    }
    expect(log.mock.calls[0]?.[0]).toBe('watching Shop (shop) — ctrl-c to stop');
  });
});

describe('watch output', () => {
  it('formats the clock as HH:MM:SS', () => {
    expect(watch.formatClock(new Date(2026, 11, 7, 1, 2, 3))).toBe('01:02:03');
    expect(watch.formatClock()).toMatch(/^\d\d:\d\d:\d\d$/);
  });

  it('adds the hint of a CLI error to the error line', async () => {
    const { CliError } = await import('../../../packages/core/src/errors');
    expect(watch.formatPullError(new CliError('http_error', 'sync failed (429): x', 'Wait.'))).toBe('  sync failed (429): x\n  hint: Wait.');
    expect(watch.formatPullError(new CliError('http_error', 'sync failed (500): x'))).toBe('  sync failed (500): x');
    expect(watch.formatPullError('plain')).toBe('  plain');
  });

  it('stamps every sync with the time', async () => {
    const log = mock((..._args: unknown[]) => undefined);
    const realLog = console.log;
    console.log = log;
    try {
      await runFor(20);
    } finally {
      console.log = realLog;
    }
    // A sync line: the wall-clock time, then the word sync.
    expect(String(log.mock.calls[1]?.[0])).toMatch(/^\d\d:\d\d:\d\d sync$/);
  });
});
