import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/sdk-spec';

import { selectTools } from '../src/tools.js';

const now = new Date('2026-01-01T00:00:00.000Z');
const tool = (id: string, name: string, description?: string) => ({ id, name, ...(description ? { description } : {}), createdAt: now, updatedAt: now });

const spec = (plugins: unknown[]) =>
  ({
    externalTools: { 't-git': tool('t-git', 'gitlab', 'Code host'), 't-run': tool('t-run', 'runner'), 't-anon': { name: 'anon', createdAt: now, updatedAt: now } },
    plugins,
  }) as unknown as ProjectSpecification;

const install = (id: string, toolIds: string[] | undefined, enabled = true) => ({ id, version: '1.0.0', enabled, configuration: {}, serviceIds: [], ...(toolIds ? { toolIds } : {}) });

describe('selectTools', () => {
  it('gives the tools one installation is installed on, by name, with the description when there is one', () => {
    const data = spec([install('io.ex.git', ['t-run', 't-git'])]);

    expect(selectTools(data, 'io.ex.git')).toEqual([{ id: 't-git', name: 'gitlab', description: 'Code host' }, { id: 't-run', name: 'runner' }]);
  });

  it('gives none without a choice, for a disabled or another installation, or a tool that is gone', () => {
    expect(selectTools(spec([install('io.ex.git', undefined)]), 'io.ex.git')).toEqual([]);
    expect(selectTools(spec([install('io.ex.git', ['t-git'], false)]), 'io.ex.git')).toEqual([]);
    expect(selectTools(spec([install('io.ex.git', ['t-git'])]), 'io.ex.other')).toEqual([]);
    expect(selectTools(spec([install('io.ex.git', ['t-gone', 't-anon'])]), 'io.ex.git')).toEqual([]);
    expect(selectTools({} as ProjectSpecification, 'io.ex.git')).toEqual([]);
  });
});
