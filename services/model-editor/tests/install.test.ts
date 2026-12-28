import { afterEach, describe, expect, it } from 'bun:test';
import { buildInstallBody, installPlugins, mergeElements, parsePluginSpec } from '../src/install';
import { buildProgram } from '../src/program';
import { setPrinter, setTransport, type ApiRequest } from '../src/transport';

afterEach(() => {
  setTransport(undefined);
  setPrinter((value) => console.log(JSON.stringify(value, null, 2)));
});

describe('genara install, uninstall, ls', () => {
  it('reads a plugin as namespace/name with an optional version', () => {
    expect(parsePluginSpec('genara/nestjs')).toEqual({ namespace: 'genara', name: 'nestjs' });
    expect(parsePluginSpec('genara/nestjs@0.13.0')).toEqual({ namespace: 'genara', name: 'nestjs', version: '0.13.0' });
    expect(() => parsePluginSpec('nestjs')).toThrow('nestjs is no plugin');
    expect(() => parsePluginSpec('genara/nestjs@')).toThrow('is no plugin');
  });

  it('sends only the version and options named', () => {
    expect(buildInstallBody({ namespace: 'genara', name: 'nestjs' }, {})).toEqual({});
    expect(buildInstallBody({ namespace: 'genara', name: 'prisma', version: '4.24.0' }, { config: { migrations: false } })).toEqual({ version: '4.24.0', config: { options: { migrations: false } } });
  });

  it('replaces the elements of a named kind and keeps the others', () => {
    const current = [{ type: 'service', id: 's1' }, { type: 'database', id: 'd1' }];
    expect(mergeElements(current, {})).toBeUndefined();
    expect(mergeElements(current, { services: ['app', 'web'] })).toEqual([{ type: 'database', id: 'd1' }, { type: 'service', id: 'app' }, { type: 'service', id: 'web' }]);
    expect(mergeElements(current, { databases: [], events: ['placed'], serviceConfig: { app: { migrations: true } } })).toEqual([
      { type: 'service', id: 's1' },
      { type: 'event', id: 'placed' },
      { type: 'service', id: 'app', config: { options: { migrations: true } } },
    ]);
  });

  it('installs a new plugin first, so a kind nobody named gets what the server gives it', async () => {
    const seen: ApiRequest[] = [];
    const answers: unknown[] = [[], { pluginPath: 'genara/prisma', appliesTo: [{ type: 'service', id: 's1' }, { type: 'database', id: 'd1' }], alsoEnabled: ['x'] }, { pluginPath: 'genara/prisma' }];
    const printed: unknown[] = [];
    setTransport(async (request) => (seen.push(request), answers[seen.length - 1]));
    setPrinter((value) => printed.push(value));
    await installPlugins(['genara/prisma@4.32.0'], { project: 'p', databases: ['shop'] });
    expect(seen.map(({ method, body }) => [method, body])).toEqual([
      ['GET', undefined],
      ['PATCH', { version: '4.32.0' }],
      ['PATCH', { version: '4.32.0', appliesTo: [{ type: 'service', id: 's1' }, { type: 'database', id: 'shop' }] }],
    ]);
    expect(printed).toEqual([{ pluginPath: 'genara/prisma', alsoEnabled: ['x'] }]);
  });

  it('are words of their own, and model plugins is gone', () => {
    const program = buildProgram();
    const words = program.commands.map((command) => command.name());
    expect(words).toEqual(expect.arrayContaining(['model', 'install', 'uninstall', 'ls']));
    const model = program.commands.find((command) => command.name() === 'model')!;
    expect(model.commands.map((command) => command.name())).not.toContain('plugins');
  });
});
