import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { diffRenders, MemoryStore } from '@genara-io/engine';
import { buildFileChange, DiskStore, syncFolder } from '../src';

describe('buildFileChange', () => {
  it('counts the lines that came and went and holds the diff', () => {
    const change = buildFileChange('loan.ts', 'class Loan {\n  id: string;\n  note: string;\n}\n', 'class Loan {\n  id: string;\n  dueAt: Date;\n  renewals: number;\n}\n');
    expect(change).toMatchObject({ path: 'loan.ts', added: 2, removed: 1 });
    expect(change?.diff).toContain('-  note: string;\n+  dueAt: Date;\n+  renewals: number;\n');
  });

  it('counts a changed line that looks like the head of a diff', () => {
    expect(buildFileChange('a.sql', '-- old\nselect 1;\n', '++ new\nselect 1;\n')).toMatchObject({ added: 1, removed: 1 });
  });

  it('is null for the same text', () => {
    expect(buildFileChange('a.ts', 'a\n', 'a\n')).toBeNull();
  });
});

it('a sync gives the changes of the files that were there, not of new ones, and not the lines of the user', async () => {
  const old = 'class Loan {\n  id: string;\n}\n';
  const store = new MemoryStore();
  store.write('loan.ts', `// mine\n${old}`);
  const changeSet = diffRenders(new Map([['loan.ts', old]]), new Map([['loan.ts', old.replace('}', '  dueAt: Date;\n}')], ['new.ts', 'export {};\n']]));
  const result = await syncFolder({ root: '/p', store, requestSync: async () => ({ spec: {}, changeSet, previous: { 'loan.ts': old } }) });

  expect(result.written.sort()).toEqual(['loan.ts', 'new.ts']);
  expect(result.changes).toEqual([{ path: 'loan.ts', added: 1, removed: 0, diff: expect.stringContaining('+  dueAt: Date;') }]);
});

it('the copy of the render an older genara kept in .genara/ goes with the next write, the rest stays', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'genara-copy-'));
  try {
    mkdirSync(path.join(root, '.genara/render/src'), { recursive: true });
    writeFileSync(path.join(root, '.genara/render/src/main.ts'), 'old');
    writeFileSync(path.join(root, '.genara/project.json'), '{}');
    new DiskStore(root).write('.genara/spec.json', '{}');
    expect(readdirSync(path.join(root, '.genara')).sort()).toEqual(['.gitignore', 'project.json', 'spec.json']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('the .gitignore an older genara wrote learns the logs of a pull', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'genara-ignore-'));
  try {
    const store = new DiskStore(root);
    store.write('.genara/spec.json', '{}');
    const ignore = path.join(root, '.genara/.gitignore');
    const written = readFileSync(ignore, 'utf8');
    expect(written.split('\n')).toEqual([expect.stringContaining('# '), '*.log', '']);
    const old = [
      '# Written by genara. render/ is a cache of the unformatted render; genara run rebuilds it.\nrender/\n',
      '# Written by genara. render/ is a cache of the unformatted render, pull.log says what the last pull did.\nrender/\npull.log\n',
    ];
    for (const text of old) {
      writeFileSync(ignore, text);
      store.write('.genara/spec.json', '{}');
      expect(readFileSync(ignore, 'utf8')).toBe(written);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
