import { describe, expect, it } from 'bun:test';
import { updatePluginSchema } from '../../src/schemas/plugin';

describe('plugin config groups', () => {
  it('takes groups of services and groups of databases, and refuses a group name that is no folder name', () => {
    const databases = [{ name: 'main', databaseIds: ['db-1', 'db-2'] }];
    expect(updatePluginSchema.parse({ config: { options: { groups: databases } } }).config?.options?.groups).toEqual(databases);
    expect(updatePluginSchema.safeParse({ config: { options: { groups: [{ name: 'app', serviceIds: ['s-1'] }] } } }).success).toBe(true);
    expect(updatePluginSchema.safeParse({ config: { options: { groups: [{ name: 'Main File', databaseIds: ['db-1'] }] } } }).success).toBe(false);
    expect(updatePluginSchema.safeParse({ config: { options: { groups: [{ name: 'main', databaseIds: [] }] } } }).success).toBe(false);
  });
});
