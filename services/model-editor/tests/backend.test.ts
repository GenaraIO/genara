import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findProjectRoot, platformProjectOf, writeProjectState } from '../../../packages/core/src/config';
import { backendFlag, chooseBackend, projectOf } from '../src/setup';

const dir = mkdtempSync(path.join(tmpdir(), 'genara-backend-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('the backend of a project folder', () => {
  it('finds the project folder above, as git finds its repository', () => {
    const root = path.join(dir, 'shop');
    writeProjectState(root, { projectId: 'p', backend: 'local' });
    mkdirSync(path.join(root, 'services', 'orders'), { recursive: true });
    expect(findProjectRoot(path.join(root, 'services', 'orders'))).toBe(root);
    expect(findProjectRoot(dir)).toBeNull();
  });

  it('takes --backend first, then the folder; a file without backend is cloud', () => {
    expect(backendFlag(['bun', 'x', 'model', 'services', 'list', '--backend', 'cloud'])).toBe('cloud');
    expect(backendFlag(['--backend=local'])).toBe('local');
    expect(chooseBackend('cloud', { projectId: 'p', backend: 'local' })).toBe('cloud');
    expect(chooseBackend(undefined, { projectId: 'p', backend: 'local' })).toBe('local');
    expect(chooseBackend(undefined, { projectId: 'p' })).toBe('cloud');
    expect(chooseBackend(undefined, null)).toBeUndefined();
    expect(() => chooseBackend('ftp', null)).toThrow('--backend is ftp');
  });

  it('names the project of the folder on its own backend only: a project lives local or on the platform', () => {
    const local = { projectId: 'local-1', backend: 'local' as const };
    expect(projectOf(local, 'local')).toBe('local-1');
    expect(projectOf(local, 'cloud')).toBeUndefined();
    expect(platformProjectOf({ projectId: 'local-2', backend: 'local' })).toBeUndefined();
    expect(projectOf({ projectId: 'cloud-2', backend: 'cloud' }, 'local')).toBeUndefined();
  });
});
