import { describe, expect, it } from 'bun:test';
import { resolveScope, SCOPE_KINDS, type ScopeSource } from '../src/core/scope';

const parse = (extra: Record<string, unknown>): ScopeSource => ({ contributes: {}, ...extra }) as ScopeSource;

describe('resolveScope', () => {
  it('lists the selectable kinds', () => {
    expect(SCOPE_KINDS).toEqual(['service', 'database', 'job', 'tool']);
  });

  it('returns the declared scope as it is', () => {
    expect(resolveScope(parse({ target: 'service', scope: [] }))).toEqual([]);
    expect(resolveScope(parse({ target: 'project', scope: ['database'] }))).toEqual(['database']);
  });

  it('defaults a service plugin to its services', () => {
    expect(resolveScope(parse({ target: 'service' }))).toEqual(['service']);
  });

  it('defaults a project plugin without contributions to nothing', () => {
    expect(resolveScope(parse({ target: 'project' }))).toEqual([]);
  });

  it('adds a kind for each contribution that offers a selection', () => {
    const jobRuntime = { id: 'workload', name: 'Own workload', mark: 'Wl', description: 'Own pod.' };
    const externalTool = { name: 'GitLab CE', description: 'A tool.', endpoints: [] };
    expect(resolveScope(parse({ target: 'project', contributes: { jobRuntimes: [jobRuntime] } }))).toEqual(['job']);
    expect(resolveScope(parse({ target: 'project', contributes: { externalTool } }))).toEqual(['tool']);
    const persistence = (binding: string) => ({ id: 'pg', scope: 'relational', binding, name: 'PostgreSQL', mark: 'Pg', description: 'A database.' });
    expect(resolveScope(parse({ target: 'project', contributes: { persistence: [persistence('database')] } }))).toEqual(['database']);
    expect(resolveScope(parse({ target: 'project', contributes: { persistence: [persistence('project')] } }))).toEqual([]);
  });

  it('keeps the order service, database, job, tool', () => {
    const jobRuntime = { id: 'workload', name: 'Own workload', mark: 'Wl', description: 'Own pod.' };
    const persistence = { id: 'pg', scope: 'relational', binding: 'database', name: 'PostgreSQL', mark: 'Pg', description: 'A database.' };
    const externalTool = { name: 'GitLab CE', description: 'A tool.', endpoints: [] };
    expect(resolveScope(parse({ target: 'service', contributes: { externalTool, jobRuntimes: [jobRuntime], persistence: [persistence] } }))).toEqual(['service', 'database', 'job', 'tool']);
  });
});
