import { expect, it } from 'bun:test';
import { packageJson } from '../src/package-json';

it('writes test scripts that pass before the first test exists', () => {
  const { scripts } = JSON.parse(packageJson('orders')) as { scripts: Record<string, string> };
  expect(scripts['test']).toContain('--pass-with-no-tests');
  expect(scripts['test:cov']).toContain('--pass-with-no-tests');
});
