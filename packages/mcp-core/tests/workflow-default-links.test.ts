import { describe, expect, it } from 'bun:test';
import { buildDefaultLinks } from '../src/workflow-doc';

describe('arrows a workflow gets without links', () => {
  it('points every actor at every endpoint and leaves other steps unconnected', () => {
    const steps = [{ kind: 'actor', name: 'World' }, { kind: 'endpoint', refId: 'e1' }, { kind: 'endpoint', refId: 'e2' }, { kind: 'database', refId: 'd' }] as const;
    expect(buildDefaultLinks([...steps])).toEqual([{ from: 0, to: 1 }, { from: 0, to: 2 }]);
  });

  it('chains the steps when there is no actor or no endpoint', () => {
    expect(buildDefaultLinks([{ kind: 'endpoint', refId: 'e1' }, { kind: 'process', refId: 'p' }, { kind: 'database', refId: 'd' }])).toEqual([{ from: 0, to: 1 }, { from: 1, to: 2 }]);
    expect(buildDefaultLinks([{ kind: 'actor', name: 'World' }, { kind: 'process', refId: 'p' }])).toEqual([{ from: 0, to: 1 }]);
    expect(buildDefaultLinks([])).toEqual([]);
  });
});
