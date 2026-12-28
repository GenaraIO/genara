import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';

import { selectTools } from '../src/tools.js';
import { install } from './fixtures/spec-helpers.js';

const now = new Date('2026-01-01T00:00:00.000Z');
const tool = (id: string, name: string, description?: string) => ({ id, name, ...(description ? { description } : {}), createdAt: now, updatedAt: now });

const spec = (plugins: unknown[]) =>
  ({
    externalTools: { 't-git': tool('t-git', 'gitlab', 'Code host'), 't-run': tool('t-run', 'runner'), 't-anon': { name: 'anon', createdAt: now, updatedAt: now } },
    plugins,
  }) as unknown as ProjectSpecification;

describe('selectTools', () => {
  it('gives the tools a plugin applies to, by name, with the description when there is one', () => {
    const data = spec([install('io.ex.git', { externalTool: ['t-run', 't-git'] })]);

    expect(selectTools(data, 'io.ex.git')).toEqual([{ id: 't-git', name: 'gitlab', description: 'Code host' }, { id: 't-run', name: 'runner' }]);
  });

  it('gives none to a plugin that applies to none or is not in the spec, and leaves out a tool that is gone', () => {
    expect(selectTools(spec([install('io.ex.git')]), 'io.ex.git')).toEqual([]);
    expect(selectTools(spec([install('io.ex.git', { externalTool: ['t-git'] })]), 'io.ex.other')).toEqual([]);
    expect(selectTools(spec([install('io.ex.git', { externalTool: ['t-gone', 't-anon'] })]), 'io.ex.git')).toEqual([]);
    expect(selectTools({} as ProjectSpecification, 'io.ex.git')).toEqual([]);
  });
});
