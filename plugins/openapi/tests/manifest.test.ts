import { describe, expect, it } from 'bun:test';
import { SPEC_VERSION } from '@genara-io/model';
import { parseManifestV2, satisfies } from '@genara-io/plugin-sdk';
import { assertManifestInSync } from '@genara-io/plugin-testing';
import fastapi from '@genara/fastapi/plugin.json';
import nestjs from '@genara/nestjs/plugin.json';
import springBoot from '@genara/spring-boot/plugin.json';
import committed from '../plugin.json';

describe('genara/openapi manifest', () => {
  it('plugin.json is the output of src/manifest.ts', async () => {
    await assertManifestInSync(`${import.meta.dir}/..`);
  });

  it('validates against the SDK schema and the current SPEC_VERSION', () => {
    expect(parseManifestV2(committed).ok).toBe(true);
    expect(satisfies(SPEC_VERSION, committed.engines.spec)).toBe(true);
  });

  it('accepts the plugins of this workspace it builds on', () => {
    const ranges: Record<string, string> = committed.extends;
    for (const { id, version } of [nestjs, fastapi, springBoot]) expect({ id, fits: satisfies(version, ranges[id]!) }).toEqual({ id, fits: true });
  });
});
