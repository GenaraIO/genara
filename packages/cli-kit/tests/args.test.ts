import { expect, test } from 'bun:test';
import { findClosest, measureDistance } from '../src/args';

test('measures the distance between words', () => {
  expect(measureDistance('link', 'link')).toBe(0);
  expect(measureDistance('lnk', 'link')).toBe(1);
  expect(measureDistance('', 'run')).toBe(3);
});

test('suggests the nearest name, a prefix, and nothing for a stranger', () => {
  expect(findClosest('lnik', ['link', 'login'])).toBe('link');
  expect(findClosest('ren', ['render', 'run'])).toBe('render');
  expect(findClosest('banana', ['link', 'login'])).toBeUndefined();
});
