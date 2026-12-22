import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { run } from '../src/program.js';

test('genara guide prints skills/genara/SKILL.md as it is', async () => {
  const chunks: string[] = [];
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string) => (chunks.push(String(chunk)), true)) as typeof process.stdout.write;
  try {
    await run(['guide']);
  } finally {
    process.stdout.write = write;
  }
  expect(chunks.join('')).toBe(readFileSync(new URL('../../../skills/genara/SKILL.md', import.meta.url), 'utf8'));
  expect(chunks.join('')).toContain('`genara guide` prints this text.');
});
