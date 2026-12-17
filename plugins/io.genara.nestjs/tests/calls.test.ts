import { describe, expect, it } from 'bun:test';
import { callGraphOf, closesCycle } from '../src/group/calls';
import { threeServiceSpec } from './fixture';

describe('callGraphOf', () => {
  it('marks only endpoints an actor calls as external and ignores dangling elements', () => {
    const graph = callGraphOf(threeServiceSpec());
    expect([...graph.external].sort()).toEqual(['e-3', 'e-web']);
  });

  it('collects calls between services from endpoint and process arrows', () => {
    const graph = callGraphOf(threeServiceSpec());
    expect(Object.fromEntries([...graph.calls].map(([from, to]) => [from, [...to].sort()]))).toEqual({
      'svc-web': ['svc-api'],
      'svc-api': ['svc-report'],
      'svc-report': ['svc-api'],
    });
  });

  it('lets an arrow into a whole service reach all its endpoints, from an actor as a route, from another service as a call', () => {
    const spec = threeServiceSpec();
    spec.workflows['wf-1']!.elements = {
      'el-world': { type: 'actor', name: 'World' },
      'el-api': { type: 'service', serviceId: 'svc-api' },
      'el-web': { type: 'service', serviceId: 'svc-web' },
      'el-report': { type: 'service', serviceId: 'svc-report' },
      'el-nobody': { type: 'service', serviceId: '' },
    } as never;
    spec.workflows['wf-1']!.connectors = {
      'c-1': { originId: 'el-world', destinationId: 'el-api' },
      'c-2': { originId: 'el-web', destinationId: 'el-report' },
      'c-3': { originId: 'el-report', destinationId: 'el-report' },
      'c-4': { originId: 'el-world', destinationId: 'el-nobody' },
    } as never;
    const graph = callGraphOf(spec);
    expect([...graph.external].sort()).toEqual(['e-1', 'e-2', 'e-3']);
    expect(Object.fromEntries([...graph.calls].map(([from, to]) => [from, [...to]]))).toEqual({ 'svc-web': ['svc-report'] });
    expect(Object.fromEntries([...graph.callers].map(([id, from]) => [id, [...from]]))).toEqual({ 'e-refresh': ['svc-web'] });
  });

  it('survives a spec without workflows, endpoints or processes', () => {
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
