import { describe, expect, it } from 'bun:test';
import { parseManifestV2, satisfies } from '@genara-io/plugin-sdk';
import { assertManifestInSync } from '@genara-io/plugin-testing';
import envoy from '@genara/envoy/plugin.json';
import compose from '@genara/docker-compose/plugin.json';
import helm from '@genara/helm/plugin.json';
import nestjs from '@genara/nestjs/plugin.json';
import committed from '../plugin.json';
// The schema version orchestrateExport validates engines.spec against; not resolvable as a package here.
import { SPEC_VERSION } from '@genara-io/model';

describe('genara/spire manifest', () => {
  it('plugin.json is the output of src/manifest.ts', async () => {
    await assertManifestInSync(`${import.meta.dir}/..`);
  });

  it('validates against the SDK schema and the current SPEC_VERSION', () => {
    expect(parseManifestV2(committed).ok).toBe(true);
    expect(satisfies(SPEC_VERSION, committed.engines.spec)).toBe(true);
  });

  it('accepts the plugins of this workspace it builds on', () => {
    const ranges: Record<string, string> = { ...committed.dependencies, ...committed.extends };
    for (const { id, version } of [nestjs, helm, envoy, compose]) expect({ id, fits: satisfies(version, ranges[id]!) }).toEqual({ id, fits: true });
  });
});
