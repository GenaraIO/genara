import { afterEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findNodeModules } from '../../lib/plugins/sources';

const previousCwd = process.cwd();
const previousConfigured = process.env.GENARA_NODE_MODULES;
const made: string[] = [];

const makeDir = (): string => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'genara-node-modules-')));
  made.push(dir);
  return dir;
};

afterEach(() => {
  process.chdir(previousCwd);
  if (previousConfigured === undefined) delete process.env.GENARA_NODE_MODULES;
  else process.env.GENARA_NODE_MODULES = previousConfigured;
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the node_modules a plugin bundle resolves through', () => {
  it('is GENARA_NODE_MODULES when it is set', () => {
    process.env.GENARA_NODE_MODULES = '/opt/genara/node_modules';
    expect(findNodeModules()).toBe('/opt/genara/node_modules');
  });

  it('is the nearest one above the working directory that holds @genara-io/plugin-sdk', () => {
    delete process.env.GENARA_NODE_MODULES;
    const root = makeDir();
    mkdirSync(path.join(root, 'node_modules', '@genara-io', 'plugin-sdk'), { recursive: true });
    mkdirSync(path.join(root, 'project', 'node_modules', '@genara-io', 'sdk'), { recursive: true });
    process.chdir(path.join(root, 'project'));
    expect(findNodeModules()).toBe(path.join(root, 'node_modules'));
  });

  it("is the program's own when the working directory has none", () => {
    delete process.env.GENARA_NODE_MODULES;
    process.chdir(makeDir());
    expect(findNodeModules()).toBe(path.join(previousCwd, 'node_modules'));
  });
});
