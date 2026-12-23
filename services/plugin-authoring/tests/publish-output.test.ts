import { describe, expect, it } from 'bun:test';
import { formatPublishResult, shortenReason } from '../src/extension';

const icons = Array.from({ length: 85 }, (_, index) => `"icon${index}"`).join('|');

describe('the output of genara plugin publish', () => {
  it('counts the unchanged plugins and shortens refusals', () => {
    const lines = formatPublishResult({
      ok: false,
      root: '/repo',
      registry: 'https://registry.genara.io',
      published: ['genara/zod@1.27.0'],
      unchanged: Array.from({ length: 36 }, (_, index) => `genara/p${index}@1.0.0`),
      failed: [
        `plugins/commander: Registry https://registry.genara.io answered 400 for /publish: ERR_VALIDATION (manifest.icon Invalid option: expected one of ${icons}).`,
        'fixtures/base: Registry https://registry.genara.io answered 409 for /publish: ERR_ARTIFACT_VERSION_EXISTS.',
      ],
      skipped: ['other: manifestVersion: Invalid input: expected 2; id: Invalid input; version: Invalid input'],
    });
    expect(lines).toEqual([
      '  published genara/zod@1.27.0',
      '  failed    plugins/commander: the registry answered 400: ERR_VALIDATION (manifest.icon Invalid option: expected one of 85 names).',
      '  failed    fixtures/base: the registry answered 409: this version is in the catalog with other content; raise the version',
      '  skipped   other: manifestVersion: Invalid input: expected 2 (and 2 more)',
      '36 unchanged; 1 skipped; registry https://registry.genara.io; --json lists every plugin',
    ]);
  });

  it('says so in one line when everything is in the catalog already', () => {
    const lines = formatPublishResult({ ok: true, root: '/repo', registry: 'https://registry.genara.io', published: [], unchanged: ['genara/a@1.0.0', 'genara/b@1.0.0'], failed: [], skipped: [] });
    expect(lines).toEqual(['nothing to publish: 2 plugin(s) are in https://registry.genara.io already']);
    expect(shortenReason('plain')).toBe('plain');
  });
});
