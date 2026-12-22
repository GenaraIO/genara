import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildProjectRenderWords, readFolderProject } from '../src/extension';

const root = mkdtempSync(join(tmpdir(), 'render-folder-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const folder = (name: string, state?: object): string => {
  const dir = join(root, name);
  mkdirSync(join(dir, '.genara'), { recursive: true });
  if (state) writeFileSync(join(dir, '.genara', 'project.json'), JSON.stringify(state));
  return dir;
};

describe('genara render without --project', () => {
  it('renders the local project of the folder, also from a folder below it', () => {
    const dir = folder('shop', { projectId: 'p-1', backend: 'local' });
    mkdirSync(join(dir, 'src', 'deep'), { recursive: true });
    expect(readFolderProject(dir)).toBe('p-1');
    expect(readFolderProject(join(dir, 'src', 'deep'))).toBe('p-1');
    expect(buildProjectRenderWords({ plan: true }, 'p-1')).toEqual(['render-project', '--project', 'p-1', '--plan']);
  });

  it('refuses a platform project with the command that pulls it', () => {
    const dir = folder('platform', { projectId: 'p-2' });
    expect(() => readFolderProject(dir)).toThrow(/platform project/);
  });

  it('finds nothing outside a project', () => {
    expect(readFolderProject(folder('plain'))).toBeNull();
  });
});
