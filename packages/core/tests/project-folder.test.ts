import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { assertFolderFree, pickFreeFolder, ProjectFolderError, readFolderProject, resolveProjectFolder } from '../src/project-folder';

const linkedTo = (projectId: string): string => {
  const folder = mkdtempSync(path.join(tmpdir(), 'genara-folder-'));
  mkdirSync(path.join(folder, '.genara'));
  writeFileSync(path.join(folder, '.genara', 'project.json'), JSON.stringify({ projectId }));
  return folder;
};

describe('the folder of a project, the same for genara init and the web app', () => {
  it('reads ~ as the home and a relative path against where the user stands', () => {
    expect(resolveProjectFolder('~/work/shop')).toBe(path.join(homedir(), 'work', 'shop'));
    expect(resolveProjectFolder('/srv/shop/')).toBe('/srv/shop/');
    expect(resolveProjectFolder('shop', '/home/me')).toBe('/home/me/shop');
    expect(resolveProjectFolder('.', '/home/me')).toBe('/home/me');
  });

  it('refuses a relative path where nobody stands (the web app)', () => {
    expect(() => resolveProjectFolder('shop')).toThrow(ProjectFolderError);
    try {
      resolveProjectFolder('shop');
    } catch (error) {
      expect(error).toMatchObject({ apiCode: 'ERR_PROJECT_FOLDER_NOT_ABSOLUTE', code: 'usage' });
    }
  });

  it('refuses a folder of another project, with the conflict exit and a way out; the same project may take it again', () => {
    const folder = linkedTo('p1');
    expect(readFolderProject(folder)).toBe('p1');
    expect(() => assertFolderFree(folder, 'p1')).not.toThrow();
    let refused: unknown;
    try {
      assertFolderFree(folder);
    } catch (error) {
      refused = error;
    }
    expect(refused).toMatchObject({ apiCode: 'ERR_PROJECT_FOLDER_IN_USE', code: 'conflict', exit: 4 });
    expect((refused as ProjectFolderError).hint).toContain('delete its .genara folder');
    expect(() => assertFolderFree(mkdtempSync(path.join(tmpdir(), 'genara-free-')))).not.toThrow();
  });
});

describe('the default folder of the web app', () => {
  it('is <root>/<slug>, or the next free one when a project lives there (one in the trash keeps its folder)', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'genara-root-'));
    expect(pickFreeFolder('shop', root)).toBe(path.join(root, 'shop'));
    mkdirSync(path.join(root, 'shop', '.genara'), { recursive: true });
    writeFileSync(path.join(root, 'shop', '.genara', 'project.json'), '{"projectId":"old"}');
    expect(pickFreeFolder('shop', root)).toBe(path.join(root, 'shop-2'));
  });
});
