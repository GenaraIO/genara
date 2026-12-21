import { describe, expect, it } from 'bun:test';
import { firstSentence, formatCatalog, searchCatalog } from '../src/handlers/plugin-list';

const rows = [
  { id: 'genara/nestjs', path: 'genara/nestjs', version: '0.10.0', description: 'NestJS apps for the services. Each service is its own app.' },
  { id: 'genara/zod', path: 'genara/zod', version: '1.0.0', displayName: 'Zod schemas', description: 'Schemas of the data types.' },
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

  it('prints plugin, version, category and what it does, cut to the width', () => {
    const text = formatCatalog(rows, 40).split('\n');
    expect(text[0]).toStartWith('PLUGIN');
    expect(text[1]).toStartWith('genara/nestjs   0.10.0');
    expect(text.every((line) => line.length <= 40)).toBe(true);
  });
});
