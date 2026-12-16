import { expect, test } from 'bun:test';
import { collectPluginWarnings } from '../../lib/plugins/plugin-warnings';

test('collectPluginWarnings keeps only warn: lines, keyed by plugin', () => {
  const warnings = collectPluginWarnings({
    'genara/nestjs': ['info: start', 'warn: table orders has no primary key', 'warn: unused enum Status'],
    'genara/prisma': ['info: done'],
  });
  expect(warnings).toEqual([
    { plugin: 'genara/nestjs', message: 'table orders has no primary key' },
    { plugin: 'genara/nestjs', message: 'unused enum Status' },
  ]);
});
