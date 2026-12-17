import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { CATALOG, listPluginIds } from './catalog';

// A child plugin never imports the code of another plugin: the publish bundler inlines every import,
// so the copy drifts from its parent. Order goes through extends/dependencies, options through the
// manifest, files through ctx.workspace.

// A module specifier after `from`, `import(`, `require(` or a bare side-effect `import`, in single or double quotes.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)(['"])([^'"\n]+)\1/gm;

/** The specifiers in a source text that reach another plugin: by its npm name or by a path out of the plugin directory. */
export function foreignSpecifiers(source: string, file: string, pluginDir: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(SPECIFIER)) {
    const specifier = match[2] as string;
    const ownName = `io.genara.${relative(CATALOG, pluginDir).replace(/^io\.genara\./, '')}`;
    // io.genara.<other>, or io.genara.<other>/src/apply; the plugin's own name is not foreign.
    if (/^io\.genara\./.test(specifier) && specifier !== ownName && !specifier.startsWith(`${ownName}/`)) found.push(specifier);
    // A relative path that climbs out of the plugin directory.
    if (specifier.startsWith('.') && relative(pluginDir, resolve(dirname(file), specifier)).startsWith('..')) found.push(specifier);
  }
  return found;
}

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|mts|js|mjs)$/.test(entry) ? [path] : [];
  });

describe('no plugin imports the code of another plugin', () => {
  test('the rule catches a package import, a deep import and a path out of the plugin', () => {
    const dir = join(CATALOG, 'io.genara.child');
    const file = join(dir, 'src/apply.ts');
    const source = [
      "import { PLUGIN_ID } from 'io.genara.parent/src/apply';",
      "import type { X } from 'io.genara.other';",
      "const lazy = await import('../../io.genara.parent/src/apply');",
      "import { ok } from './files';",
      "import { own } from 'io.genara.child/src/files';",
    ].join('\n');

    expect(foreignSpecifiers(source, file, dir)).toEqual(['io.genara.parent/src/apply', 'io.genara.other', '../../io.genara.parent/src/apply']);
  });

  for (const id of listPluginIds()) {
    test(`${id} imports nothing from another plugin in src/`, () => {
      const dir = join(CATALOG, id);
      const offenders = sourceFiles(join(dir, 'src')).flatMap((file) =>
        foreignSpecifiers(readFileSync(file, 'utf8'), file, dir).map((specifier) => `${relative(dir, file)}: ${specifier}`),
      );
      expect(offenders).toEqual([]);
    });
  }
});
