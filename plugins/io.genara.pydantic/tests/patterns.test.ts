import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { previewDeclaration } from '@genara-io/plugin-sdk/declaration';
import { findPython } from 'io.genara.fastapi/tests/python';
import manifestJson from '../plugin.json';
import { REQUIREMENT } from '../src/types';

type CorpusEntry = { pattern: string; note: string; matches: string[]; rejects: string[] };

// The corpus plugin-sdk runs in JavaScript; here every pattern runs through the pydantic this plugin renders for.
const CORPUS = join(import.meta.dir, '../../../packages/declaration/tests/fixtures/pattern-corpus.json');
const { patterns } = JSON.parse(readFileSync(CORPUS, 'utf8')) as { patterns: CorpusEntry[] };

const parsed = parseManifestV2(manifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const manifest = parsed.manifest;

const root = mkdtempSync(join(tmpdir(), 'pydantic-patterns-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const renderModel = (entry: CorpusEntry, index: number): string =>
  previewDeclaration({
    ref: { kind: 'plugin', pluginId: manifest.id, style: 'pydantic' },
    contributors: [manifest],
    name: `Case${index}`,
    fields: [{ name: 'value', type: 'STRING', isArray: false, isRequired: true, constraints: { pattern: entry.pattern } }],
    language: 'python',
  }) as string;

const RUNNER = `
import json
import sys

from pydantic import ValidationError

results = []
for index, value in json.load(open(sys.argv[1], encoding="utf-8")):
    try:
        globals()[f"Case{index}"](value=value)
        results.append(True)
    except ValidationError:
        results.append(False)
print(json.dumps(results))
`;

describe('the pattern corpus in pydantic', () => {
  it('matches and rejects every string exactly as JavaScript does', () => {
    const models = patterns.map(renderModel);
    expect(models.filter((model) => !model.includes('Field(pattern='))).toEqual([]);
    const cases = patterns.flatMap((entry, index) => [
      ...entry.matches.map((value) => ({ index, value, expected: true })),
      ...entry.rejects.map((value) => ({ index, value, expected: false })),
    ]);
    const script = join(root, 'corpus.py');
    const input = join(root, 'cases.json');
    writeFileSync(script, ['from typing import Annotated', 'from pydantic import BaseModel, Field', ...models, RUNNER].join('\n\n'));
    writeFileSync(input, JSON.stringify(cases.map(({ index, value }) => [index, value])));

    const run = Bun.spawnSync([...findPython([REQUIREMENT], ['pydantic']), script, input]);
    expect(run.stderr.toString()).toBe('');
    const results = JSON.parse(run.stdout.toString()) as boolean[];
    const wrong = cases
      .filter((entry, position) => results[position] !== entry.expected)
      .map(({ index, value, expected }) => ({ pattern: patterns[index]!.pattern, value, expected }));
    expect(wrong).toEqual([]);
    expect(results).toHaveLength(cases.length);
  });
});
