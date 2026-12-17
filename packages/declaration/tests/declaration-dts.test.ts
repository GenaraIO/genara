import { afterAll, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import pkg from '../package.json';

// defineDeclaration's checks live in types only, and bunup's d.ts bundler has dropped or failed to
// rename parts of them twice (2026-09-28). So: build like `bun run build`, then compile against it.
const root = path.resolve(import.meta.dir, '..');
const cache = path.join(root, 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const work = mkdtempSync(path.join(cache, 'dts-check-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const run = async (cmd: string[], cwd: string) => {
  const child = Bun.spawn(cmd, { cwd, stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, output: out + err };
};

it('the built declarations still check placeholders', async () => {
  const buildArgs = pkg.scripts.build.split(' ');
  // bunup only accepts an out-dir relative to, and inside, the package.
  const build = await run(['bunx', ...buildArgs, '--out-dir', path.relative(root, path.join(work, 'dist'))], root);
  expect(build.code).toBe(0);

  writeFileSync(
    path.join(work, 'probe.ts'),
    [
      "import { defineDeclaration } from './dist/index.js';",
      "export const ok = defineDeclaration({ header: 'export const {typeName}Schema = z.object({', fieldLine: '  {name}: {type},', imports: ['x'] });",
      "export const a = defineDeclaration({ fieldLine: '  {nmae}: {type},' });",
      "export const b = defineDeclaration({ arrayTemplate: 'z.array()' });",
      "export const c = defineDeclaration({ fieldLien: 'x' });",
      '',
    ].join('\n'),
  );
  writeFileSync(
    path.join(work, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { strict: true, noEmit: true, module: 'ESNext', moduleResolution: 'bundler', target: 'ESNext', skipLibCheck: false, types: [] },
      files: ['probe.ts'],
    }),
  );

  // Resolved, not a fixed node_modules/.bin path: the workspace hoists typescript to the root node_modules.
  const tsc = Bun.resolveSync('typescript/bin/tsc', root);
  const { code, output } = await run([process.execPath, tsc, '-p', 'tsconfig.json'], work);
  expect(code).not.toBe(0);
  expect(output).not.toContain('dist/');
  expect(output).not.toContain('probe.ts(2,');
  expect(output).toContain('{nmae} is not a placeholder in fieldLine; allowed: {annotations} {name} {type} {optional}');
  expect(output).toContain('arrayTemplate needs {type}');
  expect(output).toContain("'fieldLien' does not exist");
}, 60_000);
