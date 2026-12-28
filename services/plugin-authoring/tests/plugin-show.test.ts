import { describe, expect, it } from 'bun:test';
import { findPlugin, formatPlugin } from '../src/handlers/plugin-show';

const rows = [
  {
    id: 'genara/helm', path: 'genara/helm', version: '1.50.2', description: 'The Helm chart.',
    contributes: {
      options: [
        { key: 'host', kind: 'text', label: 'Host', default: '', pattern: '[a-z.]*', maxLength: 60 },
        { key: 'replicas', kind: 'number', label: 'Replicas', description: 'Pods per service.', default: 1, min: 1, max: 10 },
        { key: 'certificates', kind: 'enum', default: 'cnpg', changeWarning: 'Restarts the database.', values: [{ value: 'cnpg' }, { value: 'openbao' }] },
        { key: 'groups', kind: 'groups', of: 'databases', default: [] },
      ],
    },
  },
  { id: 'genara/zod', path: 'genara/zod', version: '1.0.0', description: 'Schemas.', appliesTo: ['service', 'cronJob'] },
];

describe('genara plugin show', () => {
  it('names each option with its values, its default and what it changes, and a line that sets one', () => {
    expect(formatPlugin(rows[0]!).split('\n')).toEqual([
      'genara/helm 1.50.2',
      'The Helm chart.',
      '',
      'Options:',
      '  host: a text like [a-z.]* (default "")',
      '    Host',
      '',
      '  replicas: a whole number from 1 to 10 (default 1)',
      '    Pods per service.',
      '',
      '  certificates: cnpg | openbao (default "cnpg")',
      '    Restarts the database.',
      '',
      '  groups: a list of {"name": …, "databaseIds": […]} (default [])',
      '',
      'Set one, also on an installed plugin:',
      `  genara install genara/helm --config '{"replicas":2}'`,
    ]);
  });

  it('says that a plugin takes none', () => {
    expect(formatPlugin(rows[1]!)).toContain('\nApplies to: services, cron jobs\n');
    expect(formatPlugin(rows[1]!)).toEndWith('It takes no options. Install it: genara install genara/zod');
  });

  it('finds a plugin by its path or its name alone, and names those alike', () => {
    expect(findPlugin(rows, 'helm').id).toBe('genara/helm');
    expect(findPlugin(rows, 'genara/zod@1.0.0').id).toBe('genara/zod');
    expect(() => findPlugin(rows, 'helmchart')).toThrow('no plugin genara/helmchart in the catalog');
  });
});
