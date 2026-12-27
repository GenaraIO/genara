import { afterEach, expect, it } from 'bun:test';
import { mockPin } from '../data/plugins';
import { handleMockRequest } from './handle';
import { state } from './store';

const slug = 'e-commerce-backend';
const before = structuredClone(state.plugins[slug]!);
afterEach(() => {
  state.plugins[slug] = structuredClone(before);
});

const call = (method: string, path: string, body: Record<string, unknown> = {}, query = '') =>
  handleMockRequest({ method, segments: ['project', slug, 'plugins', ...path.split('/').filter(Boolean)], query: new URLSearchParams(query), body });
const readInstalled = () => call('GET', '').body as { pluginId: string; serviceIds: string[] }[];

it('removes a plugin with its settings and installs it again without them', () => {
  const eslint = mockPin('genara/eslint');
  call('PATCH', eslint, { serviceIds: ['svc-1'] });
  expect(call('DELETE', eslint).body).toMatchObject({ pluginId: eslint, alsoDisabled: [] });
  expect(readInstalled().map((entry) => entry.pluginId)).not.toContain(eslint);
  expect(call('DELETE', eslint).status).toBe(404);
  call('PATCH', eslint, { enabled: true });
  expect(readInstalled().find((entry) => entry.pluginId === eslint)?.serviceIds).toEqual([]);
});
