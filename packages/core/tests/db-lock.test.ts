import { afterAll, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readProjectFolder, saveProjectFolder } from '../src/project-folder-db';
import { prepareData } from '../src/server/data';
import { useDataDir } from './use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-lock-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Another process holds the write lock for a moment, as a second `genara init` does.
const HOLD = `const { Database } = require('bun:sqlite'); const db = new Database(process.argv[1]); db.exec('BEGIN IMMEDIATE'); console.log('locked'); setTimeout(() => { db.exec('COMMIT'); db.close(); }, 400);`;

it('waits for the write of another process', async () => {
  useDataDir(dir);
  await prepareData();
  const other = Bun.spawn([process.execPath, '-e', HOLD, join(dir, 'local-db.db')], { stdout: 'pipe' });
  await other.stdout.getReader().read();
  await saveProjectFolder('p-1', '/work/shop');
  expect(await readProjectFolder('p-1')).toBe('/work/shop');
  expect(await other.exited).toBe(0);
});
