import { describe, expect, it } from 'bun:test';
import { PLUGIN_ELEMENT_TYPES } from '@genara-io/model';
import { parseManifestV2 } from '../src/manifest';

const base = {
  manifestVersion: 2,
  id: 'genara/hello',
  version: '1.0.0',
  displayName: 'Hello',
  description: 'A test plugin.',
  vendor: 'Genara',
  engines: { genara: '^2.0.0' },
  main: 'dist/plugin.js',
  target: 'project',
};

const parse = (extra: Record<string, unknown>) => {
  const parsed = parseManifestV2({ ...base, ...extra });
  return parsed.ok ? parsed.manifest.appliesTo : parsed.errors;
};

const jobRuntime = { id: 'workload', name: 'CronJob', mark: 'CJ', description: 'Runs it.' };
const store = { id: 'sqlite', scope: 'relational', name: 'SQLite', mark: 'Sq', description: 'One file.' };

describe('manifest appliesTo', () => {
  it('takes every element type, and none when it is absent', () => {
    expect(parse({ appliesTo: [...PLUGIN_ELEMENT_TYPES] })).toEqual([...PLUGIN_ELEMENT_TYPES]);
    expect(parse({})).toEqual([]);
  });

  it('refuses an unknown type and a repeated one', () => {
    expect(parseManifestV2({ ...base, appliesTo: ['team'] }).ok).toBe(false);
    expect(parse({ appliesTo: ['event', 'event'] })).toEqual(['appliesTo: An element type appears once']);
  });

  it.each([
    ['target: service', 'service', { target: 'service' }],
    ['contributes.persistence', 'database', { contributes: { persistence: [store] } }],
    ['contributes.externalTool', 'externalTool', { contributes: { externalTool: { name: 'GitLab', description: 'The code host.' } } }],
    ['contributes.jobRuntimes', 'cronJob', { contributes: { jobRuntimes: [jobRuntime] } }],
    ['contributes.messaging', 'event', { contributes: { messaging: { name: 'Kafka', variables: ['KAFKA_BROKERS'] } } }],
  ])('wants the type %s works on', (source, type, extra) => {
    expect(parse(extra)).toEqual([`appliesTo: ${source} needs the element type ${type}`]);
    expect(parse({ ...extra, appliesTo: [type] })).toEqual([type]);
  });

  it('names the spec version, not the keys, for a manifest built for another major', () => {
    expect(parse({ engines: { genara: '^2.0.0', spec: '^13.0.0' }, scope: ['service'] })).toEqual([expect.stringContaining('needs spec ^13.0.0')]);
    expect(parse({ engines: { genara: '^2.0.0', spec: '^14.0.0' }, scope: ['service'] })).toEqual([expect.stringContaining('scope')]);
  });
});
