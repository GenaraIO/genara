import { describe, expect, test } from 'bun:test';
import { announceWhenReady, studioAddress } from '../src/extension';

describe('genara studio', () => {
  test('the address a person opens', () => {
    expect(studioAddress('127.0.0.1', '3000')).toBe('http://127.0.0.1:3000');
    expect(studioAddress('0.0.0.0', '4000')).toBe('http://localhost:4000');
    expect(studioAddress('::1', '3000')).toBe('http://[::1]:3000');
  });

  test('says where the app is and opens it once it answers', async () => {
    const lines: string[] = [];
    const opened: string[] = [];
    let calls = 0;
    const ready = await announceWhenReady('http://127.0.0.1:3000', { open: true, reachable: async () => ++calls >= 3, openUrl: (url) => void opened.push(url), say: (line) => void lines.push(line), pause: 1 });
    expect(ready).toBe(true);
    expect(lines).toEqual(['Genara Studio is running at http://127.0.0.1:3000 (ctrl-c stops it)']);
    expect(opened).toEqual(['http://127.0.0.1:3000']);
  });

  test('opens nothing when asked not to, and gives up when the app stops', async () => {
    const opened: string[] = [];
    await announceWhenReady('http://x', { open: false, reachable: async () => true, openUrl: (url) => void opened.push(url), say: () => undefined });
    expect(opened).toEqual([]);
    let running = true;
    const gaveUp = announceWhenReady('http://x', { open: true, running: () => running, reachable: async () => false, openUrl: (url) => void opened.push(url), say: () => undefined, pause: 1 });
    running = false;
    expect(await gaveUp).toBe(false);
    expect(opened).toEqual([]);
  });
});
