import { describe, expect, it } from 'bun:test';
import type { Plugin } from '@/features/plugin';
import { collectEngines, findEngine, planEngineUpdates } from './engines';

const offer = (id: string, scope = 'relational') => ({ id, scope, name: id, mark: id[0], description: '' });
const build = (id: string, appliesTo: string[], offers: object[], databaseIds?: string[]): Plugin =>
  ({
    manifest: { id, version: '1.0.0', vendor: 'Acme', description: '', appliesTo, contributes: { persistence: offers } },
    installation: { pluginId: id, enabled: databaseIds !== undefined, config: { options: {}, rules: {} }, appliesTo: (databaseIds ?? []).map((each) => ({ type: 'database', id: each })), updatedAt: null, version: '1.0.0' },
  }) as unknown as Plugin;

// Prisma took the new database by itself, and so did PostgreSQL.
const plugins = [build('prisma', ['service', 'database'], [offer('postgresql')], ['new']), build('postgresql', ['database'], [offer('postgresql')], ['new']), build('sqlite', ['database'], [offer('sqlite')])];
const pickOffer = (id: string) => collectEngines(plugins).find((entry) => entry.id === id)!;
const updates = (id: string) => planEngineUpdates(plugins, pickOffer(id), 'new').map(({ pluginId, data }) => [pluginId, data.enabled ?? false, data.appliesTo!.map((element) => element.id)]);

describe('the engine of a database', () => {
  it('goes to the chosen one; an ORM keeps the database', () => {
    expect(updates('sqlite')).toEqual([['postgresql', false, []], ['sqlite', true, ['new']]]);
    expect(updates('postgresql')).toEqual([]);
  });

  it('is what an engine says, not the ORM beside it', () => {
    const both = [plugins[0]!, build('sqlite', ['database'], [offer('sqlite')], ['new'])];
    expect(findEngine(both, { id: 'new', kind: 'relational' })?.id).toBe('sqlite');
    expect(findEngine([plugins[0]!], { id: 'new', kind: 'relational' })?.id).toBe('postgresql');
    expect(findEngine(both, { id: 'other', kind: 'relational' })).toBeUndefined();
  });
});
