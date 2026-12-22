import { describe, expect, it } from 'bun:test';
import { expandAlias } from '../src/discovery';

describe('aliases', () => {
  it('pull is run', () => {
    expect(expandAlias(['pull', '--json'])).toEqual(['run', '--json']);
  });

  it('plugin enable and disable switch a plugin in the model', () => {
    expect(expandAlias(['plugin', 'enable', 'genara/nestjs'])).toEqual(['model', 'plugins', 'update', 'genara/nestjs', '--enabled']);
    expect(expandAlias(['plugin', 'disable', 'genara/nestjs', '--json'])).toEqual(['model', 'plugins', 'update', 'genara/nestjs', '--json', '--no-enabled']);
  });

  it('leaves every other command alone', () => {
    expect(expandAlias(['plugin', 'list'])).toEqual(['plugin', 'list']);
    expect(expandAlias(['run'])).toEqual(['run']);
  });
});
