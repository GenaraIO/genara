import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { formatDevResult, resolveDevSetup, showPath, watchDevInputs } from '../src/dev';

const dir = mkdtempSync(path.join(tmpdir(), 'genara-plugin-dev-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('plugin dev setup', () => {
  it('takes this folder, the spec of its project and ./out when nothing is named', () => {
    const project = path.join(dir, 'project');
    mkdirSync(path.join(project, '.genara'), { recursive: true });
    writeFileSync(path.join(project, '.genara', 'project.json'), JSON.stringify({ projectId: 'p-1', backend: 'local' }));
    writeFileSync(path.join(project, '.genara', 'spec.json'), '{}');
    mkdirSync(path.join(project, 'plugins', 'mine'), { recursive: true });
    const cwd = path.join(project, 'plugins', 'mine');
    expect(resolveDevSetup(cwd, {})).toEqual({ dirs: [cwd], spec: path.join(project, '.genara', 'spec.json'), out: path.join(cwd, 'out'), port: 4000 });
    expect(resolveDevSetup(cwd, { dirs: ['.', '../base'], spec: 'spec.json', out: '/tmp/x', port: '4321' })).toEqual({ dirs: [cwd, path.join(project, 'plugins', 'base')], spec: path.join(cwd, 'spec.json'), out: '/tmp/x', port: 4321 });
  });

  it('asks for --spec outside a project that has one', () => {
    expect(() => resolveDevSetup(tmpdir(), {})).toThrow(/needs a specification/);
  });

  it('shows a path relative inside the working directory and absolute outside it', () => {
    expect(showPath('/work/out', '/work')).toBe('out');
    expect(showPath('/work', '/work')).toBe('.');
    expect(showPath('/elsewhere/out', '/work')).toBe('/elsewhere/out');
  });
});

describe('plugin dev output', () => {
  const result = { ok: true, created: ['a.ts'], changed: ['b.ts'], removed: ['c.ts'], files: 7, logs: { 'genara/x': ['info: two modules', 'warn: careful'] }, errors: [], messages: ['genara/y is not in the specification'], warnings: [{ plugin: 'genara/x', message: 'careful' }] };

  it('lists warnings once, messages, logs, then the files and the count', () => {
    expect(formatDevResult(result, path.join(process.cwd(), 'out'))).toEqual([
      'warning genara/x: careful',
      'genara/y is not in the specification',
      'genara/x: info: two modules',
      '  new       a.ts',
      '  changed   b.ts',
      '  removed   c.ts',
      '3 changed, 7 file(s) in out',
    ]);
  });

  it('ends a failed render with its errors and no files', () => {
    expect(formatDevResult({ ...result, ok: false, errors: ['boom'], warnings: [], logs: {}, messages: [] }, '/out')).toEqual(['error: boom']);
  });
});

describe('plugin dev watch', () => {
  it('renders again on an edit of a plugin or the spec, never on its own output inside the plugin', async () => {
    const plugin = path.join(dir, 'watched');
    const out = path.join(plugin, 'out');
    mkdirSync(path.join(plugin, 'src'), { recursive: true });
    mkdirSync(out, { recursive: true });
    const spec = path.join(dir, 'watched-spec.json');
    writeFileSync(spec, '{}');
    let renders = 0;
    const stop = watchDevInputs({ dirs: [plugin], spec, out }, () => (renders += 1), 20);
    // One write may arrive as two events, on a busy computer further apart than the debounce: at least one render, then quiet.
    const settle = async (): Promise<void> => {
      for (let seen = -1; seen !== renders; await wait(200)) seen = renders;
    };
    const rendersAfter = async (edit: () => void): Promise<number> => {
      await settle();
      renders = 0;
      edit();
      for (const end = Date.now() + 4000; renders === 0 && Date.now() < end; ) await wait(20);
      return renders;
    };
    try {
      // FSEvents on macOS reports the folders made just before the watch began; those are not edits.
      await wait(200);
      await settle();
      renders = 0;
      writeFileSync(path.join(out, 'rendered.ts'), 'x');
      mkdirSync(path.join(plugin, 'node_modules'), { recursive: true });
      writeFileSync(path.join(plugin, 'node_modules', 'dep.js'), 'x');
      await wait(200);
      expect(renders).toBe(0);
      expect(await rendersAfter(() => writeFileSync(path.join(plugin, 'src', 'apply.ts'), 'export {}'))).toBeGreaterThan(0);
      expect(await rendersAfter(() => writeFileSync(spec, '{"name":"x"}'))).toBeGreaterThan(0);
    } finally {
      stop();
    }
  });
});
