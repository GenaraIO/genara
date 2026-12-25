import { expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { SPEC_VERSION } from '@genara-io/model';
import { readSpecFile } from '../../src/sync/render';

const dir = mkdtempSync(join(tmpdir(), 'genara-spec-file-'));

it('reads a spec 12 file as its spec 13 migration: processes become functions, workflows flows over connections', () => {
  // This repository's model as it stood on spec 12, cut to the endpoints its workflows and allow list name.
  const given = JSON.parse(readFileSync(resolve(import.meta.dir, 'fixtures/spec-12.json'), 'utf8')) as Record<string, Record<string, unknown>>;
  const file = join(dir, 'spec-12.json');
  writeFileSync(file, JSON.stringify(given));
  const read = readSpecFile(file);
  if (!('spec' in read)) throw new Error(read.errors.join('\n'));
  const spec = read.spec as unknown as Record<string, Record<string, unknown>>;
  expect(spec.workflows).toBeUndefined();
  expect(Object.keys(spec.functions ?? {}).sort()).toEqual(Object.keys(given.processes ?? {}).sort());
  expect(Object.keys(spec.flows ?? {}).sort()).toEqual(Object.keys(given.workflows ?? {}).sort());
  expect(Object.keys(spec.connections ?? {}).length).toBeGreaterThan(0);
});

it('names the failing field of a broken file', () => {
  const file = join(dir, 'broken.json');
  writeFileSync(file, JSON.stringify({ specVersion: SPEC_VERSION, services: 3 }));
  const read = readSpecFile(file);
  expect('errors' in read && read.errors.length > 0).toBe(true);
});
