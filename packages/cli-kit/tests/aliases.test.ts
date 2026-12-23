import { describe, expect, it } from 'bun:test';
import { ALIASES, expandAlias } from '../src/discovery';

describe('aliases', () => {
  it('run is pull, hidden from the overview', () => {
    expect(expandAlias(['run', '--json'])).toEqual(['pull', '--json']);
    expect(ALIASES.find((alias) => alias.from[0] === 'run')?.hidden).toBe(true);
  });

  it('logout signs out', () => {
    expect(expandAlias(['logout'])).toEqual(['login', '--logout']);
  });

  it('leaves every other command alone: plugin enable and disable are gone, install takes their place', () => {
    expect(expandAlias(['plugin', 'list'])).toEqual(['plugin', 'list']);
    expect(expandAlias(['pull'])).toEqual(['pull']);
    expect(expandAlias(['plugin', 'enable', 'genara/nestjs'])).toEqual(['plugin', 'enable', 'genara/nestjs']);
  });
});
