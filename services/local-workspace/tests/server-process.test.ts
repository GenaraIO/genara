import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findAppDir, findBuiltServer, findPackagedApp } from '../src/server-process';

test('finds no web app where there is none', () => {
  expect(findBuiltServer(['/nonexistent/app', undefined])).toBeNull();
});

test('the packaged web app is app/ beside the dist folder of the bundle', () => {
  expect(findPackagedApp('/pkg/dist/bin/genara-studio.js')).toBe(path.resolve('/pkg/dist/app'));
  expect(findPackagedApp('/pkg/dist/main.js')).toBe(path.resolve('/pkg/app'));
});

// The standalone build of frontend/ keeps server.js one level down; GENARA_APP_DIR is the top, where databases/ is.
test('finds server.js under frontend/ of the first app folder that has one and names that folder back', () => {
  const dist = mkdtempSync(path.join(tmpdir(), 'genara-dist-'));
  try {
    mkdirSync(path.join(dist, 'app', 'frontend'), { recursive: true });
    writeFileSync(path.join(dist, 'app', 'frontend', 'server.js'), '');

    const server = findBuiltServer([undefined, '/nonexistent/app', path.join(dist, 'app')]);
    expect(server).toBe(path.join(dist, 'app', 'frontend', 'server.js'));
    expect(findAppDir(server!)).toBe(path.join(dist, 'app'));
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
