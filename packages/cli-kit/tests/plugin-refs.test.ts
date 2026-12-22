import { describe, expect, it } from 'bun:test';
import { Command } from 'commander';
import { splitPluginRefs } from '../src/commander';

const program = (): Command => {
  const root = new Command('genara');
  const plugins = root.command('model').command('plugins');
  plugins.command('update').argument('<namespace>').argument('<name>').option('--project <value>').option('--enabled');
  plugins.command('overview');
  return root;
};

describe('splitPluginRefs', () => {
  it('takes genara/nestjs where <namespace> <name> are wanted', () => {
    expect(splitPluginRefs(program(), ['model', 'plugins', 'update', 'genara/nestjs', '--enabled'])).toEqual(['model', 'plugins', 'update', 'genara', 'nestjs', '--enabled']);
  });

  it('skips the value of an option before it', () => {
    expect(splitPluginRefs(program(), ['model', 'plugins', 'update', '--project', 'a/b', 'genara/nestjs'])).toEqual(['model', 'plugins', 'update', '--project', 'a/b', 'genara', 'nestjs']);
  });

  it('leaves the two-word form and other commands alone', () => {
    expect(splitPluginRefs(program(), ['model', 'plugins', 'update', 'genara', 'nestjs'])).toEqual(['model', 'plugins', 'update', 'genara', 'nestjs']);
    expect(splitPluginRefs(program(), ['model', 'plugins', 'overview', 'genara/nestjs'])).toEqual(['model', 'plugins', 'overview', 'genara/nestjs']);
  });
});
