import { afterAll, afterEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { allowFormatCommands, formatHints, readFormatSetup, type FormatCommand } from '../src/sync/formatter';

const roots: string[] = [];
const freshRoot = (): string => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'genara-format-')));
  roots.push(root);
  return root;
};
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const writeFile = (file: string, content: string): void => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
};
describe('format commands', () => {
  const trustFile = process.env.GENARA_TRUST_FILE;
  afterEach(() => {
    if (trustFile === undefined) delete process.env.GENARA_TRUST_FILE;
    else process.env.GENARA_TRUST_FILE = trustFile;
  });

  const UPPER: FormatCommand = { files: '**/*.py', command: ['tr', 'a-z', 'A-Z'] };
  const linkWith = (root: string, format: unknown): void => writeFile(path.join(root, '.genara', 'project.json'), JSON.stringify({ projectId: 'p-1', format }));
  const useTrustFile = (root: string): void => {
    process.env.GENARA_TRUST_FILE = path.join(root, 'trusted.json');
  };

  it('names no commands without a project.json or a format list, and an empty list needs no trust', () => {
    const root = freshRoot();
    expect(readFormatSetup(root)).toEqual({ declared: [], allowed: true });
    linkWith(root, undefined);
    expect(readFormatSetup(root)).toEqual({ declared: [], allowed: true });
    linkWith(root, []);
    expect(readFormatSetup(root)).toEqual({ declared: [], allowed: true });
  });

  it('blocks commands until this computer allows exactly them, and asks again once they change', () => {
    const root = freshRoot();
    useTrustFile(root);
    linkWith(root, [UPPER]);
    expect(readFormatSetup(root)).toEqual({ declared: [UPPER], allowed: false });

    allowFormatCommands([UPPER]);
    expect(readFormatSetup(root).allowed).toBe(true);

    linkWith(root, [{ ...UPPER, command: ['rm', '-rf', '.'] }]);
    expect(readFormatSetup(root).allowed).toBe(false);
  });

  it('rejects a malformed format list with the place of the mistake', () => {
    const root = freshRoot();
    linkWith(root, [{ files: '**/*.py', command: [] }]);
    expect(() => readFormatSetup(root)).toThrow('.genara/project.json: format.0.command:');
    linkWith(root, [{ files: '**/*.py', command: 'ruff format -' }]);
    expect(() => readFormatSetup(root)).toThrow('format.0.command');
  });

  it('turns a malformed list into a usage error with the hint', () => {
    const root = freshRoot();
    linkWith(root, [{ files: '**/*.py', command: [] }]);
    try {
      readFormatSetup(root);
      throw new Error('no error');
    } catch (error) {
      expect((error as { code?: string }).code).toBe('usage');
    }
  });
});

describe('formatHints', () => {
  it('says why files stayed unformatted: missing formatters, blocked commands, failed ones', () => {
    expect(formatHints({ missing: [{ name: 'biome', dir: 'services/orders' }], blocked: true, failures: ['sh -c exit 2 exited with 2'] })).toEqual([
      'hint: services/orders/package.json declares biome, but it is not installed; synced files stay unformatted until `bun install` runs there.',
      'hint: .genara/project.json names format commands this computer has not allowed; run `genara run` in a terminal to allow them, or pass --yes.',
      'hint: format command sh -c exit 2 exited with 2; those files stay unformatted.',
    ]);
  });
});
