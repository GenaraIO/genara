import { describe, expect, it } from 'bun:test';
import type { PluginReference, ProjectSpecification } from '@genara-io/model';
import { selectCronJobs } from '../src/cron-jobs.js';
import { install } from './fixtures/spec-helpers.js';

const now = new Date('2026-01-01T00:00:00.000Z');
const job = (name: string) => ({ name, schedule: '0 3 * * *', timezone: 'UTC', createdAt: now, updatedAt: now });

const spec = (plugins: PluginReference[]) =>
  ({ name: 'p', slug: 'p', services: {}, endpoints: {}, functions: {}, connections: {}, flows: {}, cronJobs: { j1: job('cleanup-a'), j2: job('cleanup-b') }, plugins }) as unknown as ProjectSpecification;

describe('selectCronJobs', () => {
  it('gives a plugin the cron jobs it applies to', () => {
    const data = spec([install('genara/in-service', { cronJob: ['j2'] }), install('genara/workload', { cronJob: ['j1', 'gone'] })]);
    expect(selectCronJobs(data, 'genara/in-service').map(({ name }) => name)).toEqual(['cleanup-b']);
    expect(selectCronJobs(data, 'genara/workload').map(({ name }) => name)).toEqual(['cleanup-a']);
  });

  it('gives none to a plugin that applies to none, is not in the spec, or in a spec without cron jobs', () => {
    expect(selectCronJobs(spec([install('genara/workload')]), 'genara/workload')).toEqual([]);
    expect(selectCronJobs(spec([]), 'genara/workload')).toEqual([]);
    expect(selectCronJobs({ ...spec([]), cronJobs: undefined, plugins: undefined }, 'genara/workload')).toEqual([]);
  });
});
