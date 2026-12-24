import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { selectCronJobs } from '../src/cron-jobs.js';

const now = new Date('2026-01-01T00:00:00.000Z');
const job = (name: string) => ({ name, schedule: '0 3 * * *', timezone: 'UTC', createdAt: now, updatedAt: now });
const install = (id: string, cronJobIds?: string[], enabled = true) => ({ id, version: '1.0.0', enabled, configuration: {}, serviceIds: [], ...(cronJobIds ? { cronJobIds } : {}) });

const spec = (plugins: ReturnType<typeof install>[]) =>
  ({ name: 'p', slug: 'p', services: {}, endpoints: {}, functions: {}, connections: {}, flows: {}, cronJobs: { j1: job('cleanup-a'), j2: job('cleanup-b'), j3: job('cleanup-c') }, plugins }) as unknown as ProjectSpecification;

const names = (layout: { name: string }[]) => layout.map((entry) => entry.name);

describe('selectCronJobs', () => {
  it('gives an installation the cron jobs it chose', () => {
    const data = spec([install('io.x.in-service', ['j2']), install('io.x.workload')]);
    expect(names(selectCronJobs(data, 'io.x.in-service'))).toEqual(['cleanup-b']);
  });

  it('runs no cron job for an installation that chose none and does not claim the rest', () => {
    expect(selectCronJobs(spec([install('io.x.in-service')]), 'io.x.in-service')).toEqual([]);
  });

  it('lets the claiming plugin take every cron job nobody chose', () => {
    const data = spec([install('io.x.in-service', ['j2']), install('io.x.workload')]);
    expect(names(selectCronJobs(data, 'io.x.workload', { claimsUnchosen: true }))).toEqual(['cleanup-a', 'cleanup-c']);
  });

  it('keeps a chosen cron job with its owner even when the claiming plugin has the same choice list', () => {
    const data = spec([install('io.x.workload', ['j1'])]);
    expect(names(selectCronJobs(data, 'io.x.workload', { claimsUnchosen: true }))).toEqual(['cleanup-a', 'cleanup-b', 'cleanup-c']);
  });

  it('ignores the choice of a disabled installation and a plugin that is not installed', () => {
    const data = spec([install('io.x.in-service', ['j2'], false), install('io.x.workload')]);
    expect(names(selectCronJobs(data, 'io.x.workload', { claimsUnchosen: true }))).toEqual(['cleanup-a', 'cleanup-b', 'cleanup-c']);
    expect(selectCronJobs(data, 'io.x.absent')).toEqual([]);
  });

  it('returns nothing for a spec without cron jobs or plugins', () => {
    expect(selectCronJobs({ ...spec([]), cronJobs: undefined, plugins: undefined } as unknown as ProjectSpecification, 'io.x.workload', { claimsUnchosen: true })).toEqual([]);
  });
});
