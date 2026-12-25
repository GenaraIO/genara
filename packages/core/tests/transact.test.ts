import { beforeAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useDataDir } from './use-data-dir';

useDataDir(mkdtempSync(join(tmpdir(), 'genara-transact-')));

const { prepareData } = await import('../src/server/data');
const { getDb, getHistoryDb } = await import('../src/db');
const { recordVersion, transact } = await import('../src/history');

const entry = (entityId: string, name: string, action: 'CREATED' | 'UPDATED' = 'UPDATED') => ({ projectId: 'p', entityType: 'SERVICE', entityId, entityName: name, action, state: { name } });
const versions = async (entityId: string) => (await getHistoryDb().entityVersion.findMany({ where: { entity_id: entityId }, orderBy: { version: 'asc' } })).map((row) => [row.version, row.entity_name]);

beforeAll(async () => {
  await prepareData();
});

test('the entries of a transaction are numbered in order, and one that changed nothing is left out', async () => {
  await transact(async (tx) => {
    recordVersion(tx, entry('a', 'one', 'CREATED'));
    recordVersion(tx, entry('a', 'two'));
    recordVersion(tx, entry('a', 'two'));
  });
  expect(await versions('a')).toEqual([[1, 'one'], [2, 'two']]);
});

test('a transaction that rolls back leaves neither the change nor an entry', async () => {
  const now = new Date();
  const failing = transact(async (tx) => {
    await tx.project.create({ data: { id: 'gone', name: 'Gone', slug: 'gone', created_at: now, updated_at: now } });
    recordVersion(tx, entry('b', 'one', 'CREATED'));
    throw new Error('no');
  });
  await expect(failing).rejects.toThrow('no');
  expect(await getDb().project.count({ where: { id: 'gone' } })).toBe(0);
  expect(await versions('b')).toEqual([]);
});

test('a change noted outside of transact is a mistake of the program, not a silent gap', async () => {
  await expect(getDb().$transaction(async (tx) => recordVersion(tx, entry('c', 'one')))).rejects.toThrow('transact()');
});
