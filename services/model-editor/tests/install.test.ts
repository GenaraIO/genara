import { describe, expect, it } from 'bun:test';
import { buildInstallBody, parsePluginSpec } from '../src/install';
import { buildProgram } from '../src/program';

describe('genara install, uninstall, ls', () => {
  it('reads a plugin as namespace/name with an optional version', () => {
    expect(parsePluginSpec('genara/nestjs')).toEqual({ namespace: 'genara', name: 'nestjs' });
    expect(parsePluginSpec('genara/nestjs@0.13.0')).toEqual({ namespace: 'genara', name: 'nestjs', version: '0.13.0' });
    expect(() => parsePluginSpec('nestjs')).toThrow('nestjs is no plugin');
    expect(() => parsePluginSpec('genara/nestjs@')).toThrow('is no plugin');
  });

  it('installs switched on, and sends only the version, scope and options named', () => {
    expect(buildInstallBody({ namespace: 'genara', name: 'nestjs' }, {})).toEqual({ enabled: true });
    expect(buildInstallBody({ namespace: 'genara', name: 'prisma', version: '4.24.0' }, { services: ['app'], databases: ['shop'], config: { migrations: false }, serviceConfig: { app: { options: { migrations: true } } } })).toEqual({
      enabled: true,
      version: '4.24.0',
      serviceIds: ['app'],
      databaseIds: ['shop'],
      config: { options: { migrations: false } },
      serviceConfig: { app: { options: { migrations: true } } },
    });
  });

  it('are words of their own, and model plugins is gone', () => {
    const program = buildProgram();
    const words = program.commands.map((command) => command.name());
    expect(words).toEqual(expect.arrayContaining(['model', 'install', 'uninstall', 'ls']));
    const model = program.commands.find((command) => command.name() === 'model')!;
    expect(model.commands.map((command) => command.name())).not.toContain('plugins');
  });
});
