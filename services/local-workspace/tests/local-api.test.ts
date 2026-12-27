import { describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { openLocalApi } from '../../../packages/cli-kit/src/studio-link';
import { serveApiLines } from '../src/local-api';

describe('genara studio api', () => {
  it('answers one JSON line per request line, skips blank lines and turns a failure into a 500 answer', async () => {
    const written: string[] = [];
    const log = console.log;
    try {
      await serveApiLines(
        Readable.from(['{"method":"GET","segments":["project"]}\n', '\n', 'not json\n']),
        (line) => written.push(line),
        async (request) => ({ status: 200, body: { seen: request.segments } }),
      );
    } finally {
      console.log = log;
    }
    expect(written.map((line) => JSON.parse(line))).toEqual([
      { status: 200, body: { seen: ['project'] } },
      { status: 500, body: { code: 'ERR_LOCAL_API', message: expect.any(String) } },
    ]);
  });
});

describe('the link of another extension to genara studio api', () => {
  it('sends requests in order, matches the answers, and reports a stopped process', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'genara-studio-link-'));
    try {
      // A stand-in for genara-studio: echoes each request's segments, stops on a segment "die".
      const script = path.join(dir, 'fake-studio.ts');
      writeFileSync(
        script,
        `import { createInterface } from 'node:readline';
if (process.argv[2] !== 'api') process.exit(9);
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  if (request.segments[0] === 'die') { console.error('gone'); process.exit(3); }
  console.log(JSON.stringify({ status: 200, body: request.segments }));
}`,
      );
      const link = openLocalApi({ word: 'studio', command: [process.execPath, script], location: script });
      const [first, second] = await Promise.all([link.call({ method: 'GET', segments: ['a'] }), link.call({ method: 'GET', segments: ['b'] })]);
      expect(first).toEqual({ status: 200, body: ['a'] });
      expect(second).toEqual({ status: 200, body: ['b'] });
      await expect(link.call({ method: 'GET', segments: ['die'] })).rejects.toThrow('gone');
      link.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports the message of a process that ended before its message arrived', async () => {
    // The background process holds stderr and writes to it after its parent is gone.
    const link = openLocalApi({ word: 'studio', command: ['sh', '-c', '(sleep 0.2; echo gone >&2) & exit 3'], location: 'sh' });
    await expect(link.call({ method: 'GET', segments: ['a'] })).rejects.toThrow('gone');
  });
});
