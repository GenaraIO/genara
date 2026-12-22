import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DiskStore } from '../../src/sync/disk-store';
import { readSpecSnapshot, writeSpecSnapshot } from '../../src/kernel/spec-snapshot';

const roots: string[] = [];
const freshStore = () => {
  const root = mkdtempSync(path.join(tmpdir(), 'genara-snapshot-'));
  roots.push(root);
  return new DiskStore(root);
};

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test('has no base before the first sync', () => {
  expect(readSpecSnapshot(freshStore())).toBeUndefined();
});

test('reads back what it wrote', () => {
  const store = freshStore();
  writeSpecSnapshot(store, { project: { name: 'demo' } });
  expect(readSpecSnapshot(store)).toEqual({ project: { name: 'demo' } });
});

test('treats an unreadable snapshot as no base', () => {
  const store = freshStore();
  store.write('.genara/spec.json', '{not json');
  expect(readSpecSnapshot(store)).toBeUndefined();
});

test('writes the same bytes the render writes', () => {
  const store = freshStore();
  writeSpecSnapshot(store, { a: 1 });
  expect(store.read('.genara/spec.json')).toBe('{"a":1}');
});
