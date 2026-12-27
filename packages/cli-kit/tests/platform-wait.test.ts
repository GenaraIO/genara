import { afterEach, describe, expect, it } from 'bun:test';
import { platformFetch, platformTimeout, showWaiting } from '../src/platform';

afterEach(() => {
  delete process.env.GENARA_TIMEOUT;
});

describe('calls to the platform', () => {
  it('wait long enough for the render of a large project, and as long as GENARA_TIMEOUT says', () => {
    expect(platformTimeout()).toBe(240_000);
    process.env.GENARA_TIMEOUT = '30';
    expect(platformTimeout()).toBe(30_000);
  });

  it('give up after GENARA_TIMEOUT seconds with a network error', async () => {
    process.env.GENARA_TIMEOUT = '1';
    const hang = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)))) as unknown as typeof fetch;
    await expect(platformFetch('http://x', {}, 'render', hang)).rejects.toMatchObject({ code: 'network', message: 'the platform did not answer within 1 s (render)' });
  });

  it('show a waiting line only in a terminal, and clear it', async () => {
    const written: string[] = [];
    const tty = { isTTY: true, write: (text: string) => written.push(text) } as unknown as NodeJS.WriteStream;
    const stop = showWaiting('render', tty, []);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    stop();
    expect(written[0]).toContain('waiting for the platform (render) … 1 s');
    expect(written.at(-1)).toBe('\r\x1b[K');
    const quiet: string[] = [];
    showWaiting('render', { isTTY: true, write: (text: string) => quiet.push(text) } as unknown as NodeJS.WriteStream, ['--json'])();
    expect(quiet).toEqual([]);
  });
});
