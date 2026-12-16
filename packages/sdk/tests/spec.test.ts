import { describe, expect, it } from 'bun:test';

import {
  dataTypesOf,
  endpointsOf,
  selectorChain,
  serviceOf,
  targetOf,
  type ProjectSpec,
  type ServiceSpec,
} from '../src/spec.js';

const service = (id: string, over: Partial<ServiceSpec> = {}): ServiceSpec => ({
  id,
  name: id,
  language: 'typescript',
  framework: 'nestjs',
  ...over,
});

const spec = {
  services: [service('svc-a'), service('svc-b')],
  dataTypes: [
    { id: 'dt-shared', name: 'Shared', fields: [] },
    { id: 'dt-a', name: 'OnlyA', fields: [], serviceIds: ['svc-a'] },
    { id: 'dt-b', name: 'OnlyB', fields: [], serviceIds: ['svc-b'] },
    { id: 'dt-empty', name: 'EmptyList', fields: [], serviceIds: [] },
  ],
  endpoints: [
    { id: 'ep-a', path: '/a', method: 'GET', operation: 'list', serviceId: 'svc-a' },
    { id: 'ep-b', path: '/b', method: 'GET', operation: 'list', serviceId: 'svc-b' },
  ],
} as unknown as ProjectSpec;

describe('serviceOf', () => {
  it('finds a service by id and answers undefined for an unknown one', () => {
    expect(serviceOf(spec, 'svc-b')?.name).toBe('svc-b');
    expect(serviceOf(spec, 'nope')).toBeUndefined();
  });
});

describe('dataTypesOf', () => {
  // No serviceIds at all, and an EMPTY list, both mean "belongs to every service" -- a type
  // assigned to nobody would otherwise vanish from every generated project.
  it('gives a service its own types plus the unassigned ones', () => {
    expect(dataTypesOf(spec, 'svc-a').map((dataType) => dataType.id)).toEqual([
      'dt-shared',
      'dt-a',
      'dt-empty',
    ]);
  });
});

describe('endpointsOf', () => {
  it('keeps only the endpoints of the service asked about', () => {
    expect(endpointsOf(spec, 'svc-b').map((endpoint) => endpoint.id)).toEqual(['ep-b']);
  });
});

describe('targetOf', () => {
  // The strategies are SORTED, and that is load-bearing: the target is used as a cache and
  // selector key, so two identical sets written in a different order must be one target.
  it('sorts the strategies and leaves the caller list alone', () => {
    const strategies = ['zod', 'prisma'];

    expect(targetOf(service('svc-a'), strategies)).toEqual({
      language: 'typescript',
      framework: 'nestjs',
      strategies: ['prisma', 'zod'],
    });
    expect(strategies).toEqual(['zod', 'prisma']);
  });
});

describe('selectorChain', () => {
  // Specific to general, first hit wins.
  it('walks from every strategy at once down to the bare language', () => {
    expect(selectorChain(targetOf(service('svc-a'), ['prisma', 'zod']))).toEqual([
      'typescript+nestjs+prisma+zod',
      'typescript+nestjs+prisma',
      'typescript+nestjs+zod',
      'typescript+prisma',
      'typescript+zod',
      'typescript+nestjs',
      'typescript',
    ]);
  });

  it('drops the strategy rungs entirely when there are none', () => {
    expect(selectorChain(targetOf(service('svc-a'), []))).toEqual([
      'typescript+nestjs',
      'typescript',
    ]);
  });

  // One strategy makes the combined rung identical to the single one; a duplicate selector
  // would make the same mapping win twice and hide the more general one below it.
  it('never repeats a selector', () => {
    const chain = selectorChain(targetOf(service('svc-a'), ['prisma']));

    expect(chain).toEqual([
      'typescript+nestjs+prisma',
      'typescript+prisma',
      'typescript+nestjs',
      'typescript',
    ]);
    expect(new Set(chain).size).toBe(chain.length);
  });
});
