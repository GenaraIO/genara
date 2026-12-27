import { afterEach, describe, expect, it } from 'bun:test';
import type { InternalAxiosRequestConfig } from 'axios';
import { projectAxios } from '@/api/client';
import { removePlugin, updatePlugin } from './api';
import { rememberPluginId } from './pluginIds';

const adapter = projectAxios.defaults.adapter;
afterEach(() => {
  projectAxios.defaults.adapter = adapter;
});

function recordRequests(data: unknown): InternalAxiosRequestConfig[] {
  const requests: InternalAxiosRequestConfig[] = [];
  projectAxios.defaults.adapter = async (config) => {
    requests.push(config);
    return { data, status: 200, statusText: 'OK', headers: {}, config };
  };
  return requests;
}

describe('removePlugin', () => {
  it("deletes the project's plugin route and names by its pin what stays", async () => {
    rememberPluginId('acme/tools/eslint', 'acme-tools/eslint');
    const requests = recordRequests({});
    await removePlugin('demo', 'acme/prettier', ['acme/tools/eslint', 'acme/zod']);
    expect([requests[0]?.method, requests[0]?.url]).toEqual(['delete', '/demo/plugins/acme/prettier']);
    expect((requests[0]?.params as URLSearchParams).getAll('keep')).toEqual(['acme-tools/eslint', 'acme/zod']);
  });
});

describe('updatePlugin', () => {
  it('sends only what was named, and reads the pins of the answer as paths', async () => {
    rememberPluginId('acme/tools/eslint', 'acme-tools/eslint');
    const requests = recordRequests({ pluginId: 'acme-tools/eslint', enabled: true, alsoEnabled: ['acme/zod'] });
    expect(await updatePlugin('demo', 'acme/tools/eslint', { serviceIds: [] })).toMatchObject({ pluginId: 'acme/tools/eslint', alsoEnabled: ['acme/zod'] });
    expect(JSON.parse(requests[0]?.data as string)).toEqual({ serviceIds: [] });
  });
});
