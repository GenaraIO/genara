import { afterAll, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { buildProgramBundle, normalizeModulePaths } from '../src/plugins/bundle';

const PLUGIN = resolve(import.meta.dir, 'spec/fixtures/plugins/io.genara.monorepo-base');
const start = process.cwd();
afterAll(() => process.chdir(start));

const hashFrom = async (cwd: string): Promise<string> => {
  process.chdir(cwd);
  const { bundle } = await buildProgramBundle(PLUGIN);
  return createHash('sha256').update(bundle.files['dist/plugin.js']!).digest('hex');
};

describe('the bundle of a plugin', () => {
  it('is the same bytes from any working directory (the registry fingerprints them: registry 409 on a patch)', async () => {
    const hashes = new Set([await hashFrom(resolve(PLUGIN, '../../../../..')), await hashFrom(PLUGIN), await hashFrom(tmpdir())]);
    expect(hashes.size).toBe(1);
    const { bundle } = await buildProgramBundle(PLUGIN);
    expect(Buffer.from(bundle.files['dist/plugin.js']!, 'base64').toString('utf8')).toStartWith('// src/apply.ts\n');
  }, 60_000);

  it('names a module of a node_modules outside the folder without the way up to it', () => {
    expect(normalizeModulePaths('// ../../node_modules/yaml/dist/index.js\nconst a = "../x";\n// ../../packages/sdk/node_modules/zod/v4.js\n// src/apply.ts\n')).toBe(
      '// node_modules/yaml/dist/index.js\nconst a = "../x";\n// node_modules/zod/v4.js\n// src/apply.ts\n',
    );
  });
});
