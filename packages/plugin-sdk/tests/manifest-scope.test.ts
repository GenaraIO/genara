import { describe, expect, it } from 'bun:test';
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
};

const parse = (extra: Record<string, unknown>) => {
  const parsed = parseManifestV2({ ...base, ...extra });
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return parsed.manifest;
};

describe('manifest scope', () => {
  it('accepts a declared scope and an empty one, and leaves an absent one absent', () => {
    expect(parse({ scope: ['service', 'database'] }).scope).toEqual(['service', 'database']);
    expect(parse({ scope: [] }).scope).toEqual([]);
    expect(parse({}).scope).toBeUndefined();
  });

  it('refuses an unknown kind and a repeated kind', () => {
    expect(parseManifestV2({ ...base, scope: ['team'] }).ok).toBe(false);
    expect(parseManifestV2({ ...base, scope: ['tool', 'tool'] }).ok).toBe(false);
  });
});
