import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { CliError } from '../src/errors';

// The credentials file path is decided at import, from GENARA_CREDENTIALS_FILE or the home.
// So the override is set first and the module loaded after.
// Use that variable, NOT a redirected HOME. bun's homedir() does not follow a process.env.HOME set at runtime.
// The CI container once wrote into the real home that way (measured 2026-09-11). Mocking node:os hangs bun's own runner.
const home = mkdtempSync(path.join(tmpdir(), 'genara-home-'));
process.env.GENARA_CREDENTIALS_FILE = path.join(home, '.genara', 'credentials.json');

// Loaded AFTER the environment above, so the credentials path is the redirected one.
const config = await import('../src/config');

const credentialsFile = path.join(home, '.genara', 'credentials.json');
const roots: string[] = [];

const freshRoot = () => {
  const root = mkdtempSync(path.join(tmpdir(), 'genara-project-'));
  roots.push(root);
  return root;
};

beforeEach(() => {
  rmSync(path.join(home, '.genara'), { recursive: true, force: true });
});

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('credentials', () => {
  it('answers null while nobody has logged in', () => {
    expect(config.readCredentials()).toBeNull();
  });

  // A half-written file is the realistic corruption: the login was interrupted. Answering null
  // means the next `genara login` simply overwrites it.
  it('answers null for a file that is not JSON', () => {
    mkdirSync(path.dirname(credentialsFile), { recursive: true });
    writeFileSync(credentialsFile, '{ not json', 'utf8');

    expect(config.readCredentials()).toBeNull();
  });

  it('writes the credentials and reads them back', () => {
    config.writeCredentials({ apiBase: 'https://app.genara.io', sessionId: 'sid-1' });

    expect(config.readCredentials()).toEqual({
      apiBase: 'https://app.genara.io',
      sessionId: 'sid-1',
    });
    // A trailing newline, because a human opens this file.
    expect(readFileSync(credentialsFile, 'utf8').endsWith('\n')).toBe(true);
  });

  // The session id is a bearer credential for seven days. Effective on POSIX only -- Windows
  // maps chmod to the read-only flag alone and the file stays 0666 there, which is why this
  // asserts the POSIX case and states the other rather than pretending.
  it('keeps the file to the owner where the platform can', () => {
    config.writeCredentials({ apiBase: 'https://app.genara.io', sessionId: 'sid-1' });

    const mode = statSync(credentialsFile).mode & 0o777;
    if (process.platform === 'win32') expect(mode).toBeGreaterThan(0);
    else expect(mode).toBe(0o600);
  });

  it('takes a PAT from GENARA_PAT ahead of any file, for CI', () => {
    config.writeCredentials({ apiBase: 'https://app.genara.io', sessionId: 'sid-1' });
    process.env.GENARA_PAT = 'genara_pat_ci';
    try {
      expect(config.readCredentials()).toEqual({ apiBase: 'https://app.genara.io', pat: 'genara_pat_ci' });
    } finally {
      delete process.env.GENARA_PAT;
    }
  });

  it('tells an unauthenticated caller what to run', () => {
    expect(() => config.requireCredentials()).toThrow('not logged in');
    try {
      config.requireCredentials();
    } catch (error) {
      expect((error as CliError).code).toBe('not_logged_in');
      expect((error as CliError).hint).toContain('genara login');
    }
  });

  it('removes the stored login and says whether there was one', () => {
    config.writeCredentials({ apiBase: 'https://app.genara.io', sessionId: 'sid-1' });

    expect(config.deleteCredentials()).toBe(true);
    expect(config.readCredentials()).toBeNull();
    expect(config.deleteCredentials()).toBe(false);
  });

  it('hands the credentials over once they are there', () => {
    config.writeCredentials({ apiBase: 'https://app.genara.io', pat: 'genara_pat_x' });

    expect(config.requireCredentials().pat).toBe('genara_pat_x');
  });
});

describe('project state', () => {
  it('answers null for a directory that was never linked', () => {
    expect(config.readProjectState(freshRoot())).toBeNull();
  });

  it('writes the state under the project and reads it back', () => {
    const root = freshRoot();

    config.writeProjectState(root, { projectId: 'p-1', serviceIds: ['s-1'] });

    expect(config.readProjectState(root)).toEqual({
      projectId: 'p-1',
      serviceIds: ['s-1'],
    });
    expect(readFileSync(path.join(root, '.genara', 'project.json'), 'utf8').endsWith('\n')).toBe(
      true,
    );
  });

  // The message carries the command AND the directory: a developer running this in the wrong
  // folder gets both halves of the answer at once.
  it('names the directory and the command when nothing is linked', () => {
    const root = freshRoot();

    expect(() => config.requireProjectState(root)).toThrow(root);
    try {
      config.requireProjectState(root);
    } catch (error) {
      expect((error as CliError).hint).toContain('genara link');
    }
  });

  it('hands the state over once the directory is linked', () => {
    const root = freshRoot();
    config.writeProjectState(root, { projectId: 'p-1' });

    expect(config.requireProjectState(root).projectId).toBe('p-1');
  });

  // Two directories, two states: the file lives under the project, not under the home, so a
  // developer can have several checkouts linked to different projects at once.
  it('keeps two linked directories apart', () => {
    const a = freshRoot();
    const b = freshRoot();
    config.writeProjectState(a, { projectId: 'p-a' });
    config.writeProjectState(b, { projectId: 'p-b' });

    expect(config.readProjectState(a)?.projectId).toBe('p-a');
    expect(config.readProjectState(b)?.projectId).toBe('p-b');
  });
});

describe('the .genara folder of a project', () => {
  it('comes with a .gitignore for the render copies, and keeps one that is there', async () => {
    const { mkdtempSync, readFileSync, writeFileSync: write, existsSync: exists } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { ensureStateDir, writeProjectState } = await import('../src/config');
    const { DiskStore } = await import('../src/sync/disk-store');

    const linked = mkdtempSync(join(tmpdir(), 'genara-state-'));
    writeProjectState(linked, { projectId: 'p1' });
    expect(readFileSync(join(linked, '.genara', '.gitignore'), 'utf8')).toContain('\nrender/\n');

    const own = mkdtempSync(join(tmpdir(), 'genara-state-'));
    ensureStateDir(own);
    write(join(own, '.genara', '.gitignore'), 'mine\n');
    ensureStateDir(own);
    expect(readFileSync(join(own, '.genara', '.gitignore'), 'utf8')).toBe('mine\n');

    const synced = mkdtempSync(join(tmpdir(), 'genara-state-'));
    const store = new DiskStore(synced);
    store.write('src/app.ts', 'x');
    expect(exists(join(synced, '.genara'))).toBe(false);
    store.write('.genara/render/src/app.ts', 'x');
    expect(readFileSync(join(synced, '.genara', '.gitignore'), 'utf8')).toContain('render/');
  });
});
