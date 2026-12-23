import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { buildInstallCommand, detectPackageManager, ownPrefix, resolvePackages } from '../src/install';

test('resolves short names, packages and versions', () => {
  expect(resolvePackages(['local-workspace', '@genara-io/render-sync', 'plugin-authoring@1.2.3', '@acme/genara-thing'])).toEqual(['@genara-io/local-workspace', '@genara-io/render-sync', '@genara-io/plugin-authoring@1.2.3', '@acme/genara-thing']);
  expect(() => resolvePackages(['nope'])).toThrow('no extension called nope');
  expect(() => resolvePackages([])).toThrow('name the extensions');
});

test('builds the command of npm and of bun', () => {
  expect(buildInstallCommand('upgrade', ['a', 'b@2'], 'npm')).toEqual(['npm', 'install', '-g', 'a@latest', 'b@2']);
  expect(buildInstallCommand('uninstall', ['a'], 'bun')).toEqual(['bun', 'remove', '-g', 'a']);
});

test('installs into the prefix of the running core, with npm only', () => {
  expect(buildInstallCommand('install', ['a'], 'npm', '/opt/genara')).toEqual(['npm', 'install', '-g', '--prefix', '/opt/genara', 'a']);
  expect(buildInstallCommand('install', ['a'], 'bun', '/opt/genara')).toEqual(['bun', 'add', '-g', 'a']);
});

test('finds the prefix from the bin link or the script npm installed, and nothing elsewhere', () => {
  const installed = new Set([join('/opt/homebrew', 'lib', 'node_modules', '@genara-io', 'cli'), join('C:/npm', 'node_modules', '@genara-io', 'cli')]);
  const exists = (path: string): boolean => installed.has(path);
  expect(ownPrefix('/opt/homebrew/bin/genara', exists)).toBe('/opt/homebrew');
  expect(ownPrefix('/opt/homebrew/lib/node_modules/@genara-io/cli/dist/bin/genara.js', exists)).toBe('/opt/homebrew');
  expect(ownPrefix('C:/npm/node_modules/@genara-io/cli/dist/bin/genara.js', exists)).toBe('C:/npm');
  expect(ownPrefix('/usr/local/bin/genara', exists)).toBeUndefined();
  expect(ownPrefix('/Users/x/.npm/_npx/1a2b/node_modules/.bin/genara', exists)).toBeUndefined();
  expect(ownPrefix('/Users/x/genara/dist/npm/extension-manager/dist/bin/genara.js', exists)).toBeUndefined();
});

test('uses bun when the core lives in bun\'s global folder, unless told otherwise', () => {
  expect(detectPackageManager('/Users/x/.bun/install/global/node_modules/@genara-io/cli/dist/main.js', {})).toBe('bun');
  expect(detectPackageManager('/usr/local/lib/node_modules/@genara-io/cli/dist/main.js', {})).toBe('npm');
  expect(detectPackageManager('/Users/x/.bun/install/global/x.js', { GENARA_PACKAGE_MANAGER: 'npm' })).toBe('npm');
});
