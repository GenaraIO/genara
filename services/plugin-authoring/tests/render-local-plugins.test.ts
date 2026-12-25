import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { readStudioPlugins } from '../src/extension';
import type { ResourceCall } from '../../../packages/cli-kit/src/resources';

const PLUGINS = resolve(import.meta.dir, '../../../packages/core/tests/spec/fixtures/plugins');
const studio = { word: 'studio', command: ['genara-studio'], location: '/nowhere' };

describe('the local plugins of genara render --spec', () => {
  it('reads the plugin folders registered in the local database through local-workspace', async () => {
    const calls: ResourceCall[] = [];
    let closed = false;
    const link = {
      call: async (request: ResourceCall) => {
        calls.push(request);
        return { status: 200, body: [{ id: 'row-1', path: PLUGINS }] };
      },
      close: () => {
        closed = true;
      },
    };
    const local = await readStudioPlugins(new Map([['studio', studio]]), () => link);
    expect(calls).toEqual([{ method: 'GET', segments: ['local', 'plugins'] }]);
    expect(closed).toBe(true);
    expect(local.folders).toEqual([PLUGINS]);
    expect(local.sources.map((source) => source.manifest.id)).toEqual(['genara/monorepo-base', 'genara/typescript']);
  });

  it('says why there are none: local-workspace missing, or a refused answer', async () => {
    expect(await readStudioPlugins(new Map(), () => {
      throw new Error('never opened');
    })).toEqual({ sources: [], folders: [], unavailable: 'local-workspace is not installed (genara extension install local-workspace)' });
    const refused = { call: async () => ({ status: 500, body: {} }), close: () => undefined };
    expect((await readStudioPlugins(new Map([['studio', studio]]), () => refused)).unavailable).toBe('the local plugin list answered 500');
  });
});
