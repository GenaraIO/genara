import { describe, expect, it } from 'bun:test';
import { firstSentence, formatCatalog, hideOlderNames, searchCatalog } from '../src/handlers/plugin-list';

const rows = [
  { id: 'genara/nestjs', path: 'genara/nestjs', version: '0.10.0', category: 'framework', description: 'NestJS apps for the services. Each service is its own app.' },
  { id: 'genara/zod', path: 'genara/zod', version: '1.0.0', category: 'validation', displayName: 'Zod schemas', description: 'Schemas of the data types.' },
];

describe('the catalog as a list', () => {
  it('keeps the first sentence of a description', () => {
    expect(firstSentence(rows[0]!.description)).toBe('NestJS apps for the services.');
    expect(firstSentence('no full stop')).toBe('no full stop');
    expect(firstSentence(undefined)).toBe('');
  });

  it('finds by path, display name or description, case ignored', () => {
    expect(searchCatalog(rows, 'NEST').map((row) => row.id)).toEqual(['genara/nestjs']);
    expect(searchCatalog(rows, 'zod schemas').map((row) => row.id)).toEqual(['genara/zod']);
    expect(searchCatalog(rows, undefined)).toHaveLength(2);
  });

  it('prints the plugins by category, each with its version and what it does, cut to the width', () => {
    const text = formatCatalog(rows, 40).split('\n');
    expect(text[0]).toBe('FRAMEWORK');
    expect(text[1]).toStartWith('  genara/nestjs   0.10.0');
    expect(text[3]).toBe('VALIDATION');
    expect(text.every((line) => line.length <= 40)).toBe(true);
  });

  it('leaves out the older name of a renamed plugin: same description, lower version', () => {
    const renamed = [
      { id: 'genara/fastapi-service', path: 'genara/fastapi-service', version: '1.16.0', description: 'FastAPI apps.' },
      { id: 'genara/fastapi', path: 'genara/fastapi', version: '1.18.0', description: 'FastAPI apps.' },
      ...rows,
    ];
    const { rows: shown, older } = hideOlderNames(renamed);
    expect(shown.map((row) => row.id)).toEqual(['genara/fastapi', 'genara/nestjs', 'genara/zod']);
    expect(older.map((row) => row.id)).toEqual(['genara/fastapi-service']);
  });
});
