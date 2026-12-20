import { describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import { renderService } from '../src/template/render';
import { appModuleTs } from '../src/app-module';
import { packageJson } from '../src/package-json';
import { serviceTs } from '../src/service-ts';

/**
 * Since 2026-08-26 this plugin writes the three files that other plugins merge into itself.
 * Before, it harvested them from the template and trimmed them.
 * The parity suite in code-generator-service proves byte equality with the template render.
 * This file holds the two things that suite CANNOT see.
 */

describe('die drei Merge-Faelle', () => {
  it('app.module.ts und service.ts haengen nur am Servicenamen', () => {
    // Both renderers get nothing but the name. That guarantee replaces the trimming.
    // So a second name must catch everything that varies.
    for (const [name, pascal, kebab] of [
      ['billing-api', 'BillingApi', 'billing-api'],
      ['order-flow', 'OrderFlow', 'order-flow'],
    ] as const) {
      const moduleTs = appModuleTs(name);
      expect(moduleTs).toContain(`import { ${pascal}Controller } from './${kebab}.controller';`);
      expect(moduleTs).toContain(`providers: [${pascal}Service],`);
      // Prisma is NOT in here. io.genara.prisma adds it itself via applyModuleRegistration.
      expect(moduleTs).not.toContain('PrismaService');

      const service = serviceTs(name);
      expect(service).toContain(`export class ${pascal}Service {`);
      expect(service).toContain('constructor() {}');
      expect(service).not.toContain('PrismaService');
    }
  });

  it('package.json ohne Beschreibung ist gueltiges JSON', async () => {
    // The plugin runs the template for every service, so its crash on a missing description failed the whole export.
    const spec = structuredClone(MINI_SPEC) as unknown as Record<string, unknown>;
    delete (spec.services as Record<string, Record<string, unknown>>)['svc-api']!.description;

    const scratch = mkdtempSync(join(tmpdir(), 'merge-cases-'));
    let templateError = '';
    try {
      const tree = renderService({ serviceId: 'svc-api', model: spec as never, plugins: { inputVersion: 1 } });
      await tree.writeToDisk(scratch);
    } catch (error) {
      templateError = String(error);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
    expect(templateError).toBe('');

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

    // io.genara.prisma
    for (const key of ['prisma', '@prisma/client', '@prisma/adapter-pg', 'pg']) {
      expect(pkg.dependencies?.[key]).toBeUndefined();
    }
    expect(pkg.devDependencies?.['@types/pg']).toBeUndefined();
    for (const key of ['prisma:generate', 'prisma:migrate']) {
      expect(pkg.scripts?.[key]).toBeUndefined();
    }
    // io.genara.eslint / io.genara.prettier
    for (const key of ['eslint', 'prettier', 'typescript-eslint', 'eslint-config-prettier']) {
      expect(pkg.devDependencies?.[key]).toBeUndefined();
    }
    for (const key of ['lint', 'format']) {
      expect(pkg.scripts?.[key]).toBeUndefined();
    }

    // io.genara.zod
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
    // io.genara.prisma merges into this structure via mergeJson, and the mandatory test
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
