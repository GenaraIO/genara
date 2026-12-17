import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CATALOG, listPluginIds } from './catalog';

// A plugin never imports another plugin's code, so every plugin that writes per app holds its own copy of src/units.ts
// (which app a service lives in). The copies must stay byte for byte the one in io.genara.nestjs, or the plugins disagree about the folders.
const canonical = readFileSync(join(CATALOG, 'io.genara.nestjs/src/units.ts'), 'utf8');
const copies = listPluginIds().filter((id) => id !== 'io.genara.nestjs' && existsSync(join(CATALOG, id, 'src/units.ts')));

describe('src/units.ts copies', () => {
  test('there are copies to compare', () => {
    expect(copies.length).toBeGreaterThan(0);
  });

  test.each(copies)('%s holds the same units.ts as io.genara.nestjs', (id) => {
    expect(readFileSync(join(CATALOG, id, 'src/units.ts'), 'utf8')).toBe(canonical);
  });
});
