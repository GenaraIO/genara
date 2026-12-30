import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CATALOG, readManifest } from './catalog';

// Where each framework plugin writes the version its generated project asks for.
const SOURCES: Record<string, { file: string; pattern: RegExp }> = {
  // Captures ^12.0.1 from "@nestjs/core": "^12.0.1".
  nestjs: { file: 'src/package-json.ts', pattern: /"@nestjs\/core": "([^"]+)"/ },
  // Captures >=0.115,<1 from 'fastapi[standard]>=0.115,<1'.
  fastapi: { file: 'src/files.ts', pattern: /'fastapi\[standard\]([^']+)'/ },
  // Captures 4.2.0 from the version line below spring-boot-starter-parent.
  'spring-boot': { file: 'src/render.ts', pattern: /spring-boot-starter-parent<\/artifactId>\s*<version>([^<]+)</ },
  // Captures ^14.0.0 from COMMANDER_VERSION = '^14.0.0'.
  commander: { file: 'src/render.ts', pattern: /COMMANDER_VERSION = '([^']+)'/ },
  // Captures ^16.4.6 from next: '^16.4.6'.
  nextjs: { file: 'src/apply.ts', pattern: /\bnext: '([^']+)'/ },
};

describe('the framework version in the manifest', () => {
  test.each(Object.entries(SOURCES))('%s names the version it generates', (id, { file, pattern }) => {
    const generated = readFileSync(join(CATALOG, id, file), 'utf8').match(pattern)?.[1];
    // Pip separates the parts of a range with a comma, the manifest with a space.
    expect(readManifest(id).frameworkVersion).toBe(generated?.replaceAll(',', ' '));
  });
});
