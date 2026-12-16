import { describe, expect, test } from 'bun:test';
import { layeredLayout } from '../src/workflow-layout';

describe('layeredLayout', () => {
  test('puts a step one column right of its deepest caller', () => {
    const at = layeredLayout(['a', 'b', 'c'], [['a', 'b'], ['b', 'c'], ['a', 'c']]);
    expect([at.get('a'), at.get('b'), at.get('c')]).toEqual([
      { x: 0, y: 0 },
      { x: 280, y: 0 },
      { x: 560, y: 0 },
    ]);
  });

  test('stacks siblings and keeps a chain level with its caller', () => {
    const at = layeredLayout(['root', 'one', 'two', 'leaf'], [['root', 'one'], ['root', 'two'], ['two', 'leaf']]);
    expect(at.get('one')).toEqual({ x: 280, y: 0 });
    expect(at.get('two')).toEqual({ x: 280, y: 160 });
    expect(at.get('leaf')).toEqual({ x: 560, y: 160 });
  });

  test('survives a cycle instead of pushing columns to infinity', () => {
    const at = layeredLayout(['a', 'b'], [['a', 'b'], ['b', 'a']]);
    expect(new Set([at.get('a')?.x, at.get('b')?.x])).toEqual(new Set([0, 280]));
  });

  test('ignores self-loops and edges to unknown ids', () => {
    const at = layeredLayout(['a'], [['a', 'a'], ['a', 'ghost'], ['ghost', 'a']]);
    expect(at.get('a')).toEqual({ x: 0, y: 0 });
  });
});
