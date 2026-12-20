import { expect, test } from 'bun:test';
import { buildInstallCommand, detectPackageManager, resolvePackages } from '../src/install';

test('resolves short names, packages and versions', () => {
  expect(resolvePackages(['local-workspace', '@genara-io/render-sync', 'plugin-authoring@1.2.3', '@acme/genara-thing'])).toEqual(['@genara-io/local-workspace', '@genara-io/render-sync', '@genara-io/plugin-authoring@1.2.3', '@acme/genara-thing']);
  expect(() => resolvePackages(['nope'])).toThrow('no extension called nope');
  expect(() => resolvePackages([])).toThrow('name the extensions');
});

test('builds the command of npm and of bun', () => {
  expect(buildInstallCommand('upgrade', ['a', 'b@2'], 'npm')).toEqual(['npm', 'install', '-g', 'a@latest', 'b@2']);
  expect(buildInstallCommand('uninstall', ['a'], 'bun')).toEqual(['bun', 'remove', '-g', 'a']);
});

test('uses bun when the core lives in bun\'s global folder, unless told otherwise', () => {
  expect(detectPackageManager('/Users/x/.bun/install/global/node_modules/@genara-io/cli/dist/main.js', {})).toBe('bun');
  expect(detectPackageManager('/usr/local/lib/node_modules/@genara-io/cli/dist/main.js', {})).toBe('npm');
  expect(detectPackageManager('/Users/x/.bun/install/global/x.js', { GENARA_PACKAGE_MANAGER: 'npm' })).toBe('npm');
});
