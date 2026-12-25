import { describe, expect, it } from 'bun:test';
import { callGraphOf, closesCycle } from '../src/group/calls';
import { connect, ep, fn, tool } from '@genara-io/plugin-testing';
import { threeServiceSpec } from './fixture';

describe('callGraphOf', () => {
  it('marks only endpoints an actor calls as external and ignores dangling elements', () => {
    const graph = callGraphOf(threeServiceSpec());
    expect([...graph.external].sort()).toEqual(['e-3', 'e-web']);
  });

  it('collects calls between services from endpoint and function connections', () => {
    const graph = callGraphOf(threeServiceSpec());
    expect(Object.fromEntries([...graph.calls].map(([from, to]) => [from, [...to].sort()]))).toEqual({
      'svc-web': ['svc-api'],
      'svc-api': ['svc-report'],
      'svc-report': ['svc-api'],
    });
  });

  it('makes an endpoint a tool calls a route, and keeps a call inside one service out of the graph', () => {
    const spec = connect(
      { ...threeServiceSpec(), externalTools: { 't-hook': { name: 'hook' } } as never, connections: {} },
      [tool('t-hook'), ep('e-1')],
      [ep('e-web'), ep('e-refresh')],
      [ep('e-refresh'), ep('e-refresh')],
      [fn('p-1'), ep('e-refresh')],
    );
    const graph = callGraphOf(spec);
    expect([...graph.external].sort()).toEqual(['e-1']);
    expect(Object.fromEntries([...graph.calls].map(([from, to]) => [from, [...to]]))).toEqual({ 'svc-web': ['svc-report'] });
    expect(Object.fromEntries([...graph.callers].map(([id, from]) => [id, [...from]]))).toEqual({ 'e-refresh': ['svc-web'] });
  });

  it('survives a spec without connections, endpoints or functions', () => {
    const graph = callGraphOf({} as never);
    expect(graph.external.size).toBe(0);
    expect(graph.calls.size).toBe(0);
  });
});

describe('closesCycle', () => {
  it('finds a way back, also over a node it has seen before', () => {
    const graph = callGraphOf(threeServiceSpec());
    expect(closesCycle(graph, 'svc-api', 'svc-report')).toBe(true);
    expect(closesCycle(graph, 'svc-web', 'svc-api')).toBe(false);
  });
});
