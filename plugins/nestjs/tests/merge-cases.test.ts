import { describe, expect, it } from 'bun:test';
import { packageJson } from '../src/package-json';

/**
 * This plugin writes package.json itself; other plugins merge into it.
 */

describe('package.json', () => {
  it('package.json ohne Beschreibung ist gueltiges JSON', () => {
    const own = packageJson('billing-api');
    const parsed = JSON.parse(own) as { name: string; description: string };
    expect(parsed.name).toBe('billing-api');
    expect(parsed.description).toBe('');
  });

  it('package.json traegt NICHTS, was ein anderes Plugin hineinmergt', () => {
    const pkg = JSON.parse(packageJson('billing-api', 'The billing API.')) as Record<
      string,
      Record<string, string>
    >;

    // genara/prisma
    for (const key of ['prisma', '@prisma/client', '@prisma/adapter-pg', 'pg']) {
      expect(pkg.dependencies?.[key]).toBeUndefined();
    }
    expect(pkg.devDependencies?.['@types/pg']).toBeUndefined();
    for (const key of ['prisma:generate', 'prisma:migrate']) {
      expect(pkg.scripts?.[key]).toBeUndefined();
    }
    // genara/eslint / genara/prettier
    for (const key of ['eslint', 'prettier', 'typescript-eslint', 'eslint-config-prettier']) {
      expect(pkg.devDependencies?.[key]).toBeUndefined();
    }
    for (const key of ['lint', 'format']) {
      expect(pkg.scripts?.[key]).toBeUndefined();
    }

    // genara/zod
    expect(pkg.dependencies?.zod).toBeUndefined();

    // What this plugin owns itself is present.
    expect(pkg.dependencies?.['@nestjs/core']).toBe('^12.0.1');
    expect(pkg.scripts?.['start:dev']).toBe('nest start --watch');
  });

  it('package.json traegt keine Pakete, die kein generierter Code importiert', () => {
    const pkg = JSON.parse(packageJson('billing-api')) as Record<string, Record<string, string>>;
    const declared = { ...pkg.dependencies, ...pkg.devDependencies };

    for (const unused of ['axios', 'bcrypt', 'cookie-parser', 'supertest', 'source-map-support']) {
      expect(declared[unused]).toBeUndefined();
    }
    expect(pkg.dependencies?.['class-validator']).toBe('^0.15.1');
  });

  it('die Schluessel-Reihenfolge ist die des Templates, nicht alphabetisch', () => {
    // genara/prisma merges into this structure via mergeJson, and the mandatory test
    // assertDeterministic compares BYTES. A reordered file would fail there.
    expect(Object.keys(JSON.parse(packageJson('billing-api', 'x')))).toEqual([
      'name',
      'version',
      'description',
      'author',
      'private',
      'license',
      'scripts',
      'dependencies',
      'devDependencies',
    ]);
  });
});
