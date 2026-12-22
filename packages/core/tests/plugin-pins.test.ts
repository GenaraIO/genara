import { describe, expect, it } from 'bun:test';
import { matchPin, pinLocalPlugins } from '../src/plugins/pins';

const plugin = (id: string, artifactId?: string) => ({ manifest: { id }, ...(artifactId ? { artifactId } : {}) });

describe('pins of the platform', () => {
  it('name the plugin of the same id, else the only one of the same name', () => {
    const ids = ['genara/nestjs', 'genara/prisma', 'acme/prisma'];
    expect(matchPin('genara/nestjs', ids)).toBe('genara/nestjs');
    expect(matchPin('027bd348-7ed2-4d31-8ab2-e85d5cf965a9/nestjs', ids)).toBe('genara/nestjs');
    // Two plugins of that name: none is guessed.
    expect(matchPin('027bd348-7ed2-4d31-8ab2-e85d5cf965a9/prisma', ids)).toBeUndefined();
    expect(matchPin('ns/unknown', ids)).toBeUndefined();
  });

  it('give the local plugin the platform pin as its registry id, and leave one from the registry alone', () => {
    const result = pinLocalPlugins(['ns/nestjs', 'genara/zod', 'ns/sqlite'], [plugin('genara/nestjs'), plugin('genara/zod'), plugin('genara/sqlite', 'other/sqlite')]);
    expect(result.plugins).toEqual([plugin('genara/nestjs', 'ns/nestjs'), plugin('genara/zod'), plugin('genara/sqlite', 'other/sqlite')]);
    expect(result.matched).toEqual(['genara/nestjs']);
  });
});
