import { describe, expect, it } from 'bun:test';
import { canonicalJson, renderKey } from '../src/kernel/render-key';

describe('canonicalJson', () => {
  it('sorts keys at every depth and drops undefined members', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 0, y: null }], c: undefined } })).toBe(
      '{"a":{"d":[2,{"y":null,"z":0}]},"b":1}',
    );
  });

  it('prints an undefined array entry as null, like JSON.stringify', () => {
    expect(canonicalJson([undefined, 'x'])).toBe('[null,"x"]');
  });
});

describe('renderKey', () => {
  const spec = { name: 'p', plugins: [{ id: 'genara/zod', version: '1.0.0' }] };

  it('is a full sha256 and ignores key order in the spec', () => {
    const key = renderKey({ spec, renderer: '0.3.0' });
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(renderKey({ spec: { plugins: spec.plugins, name: 'p' }, renderer: '0.3.0' })).toBe(key);
  });

  it('changes with the spec, the renderer and the service selection', () => {
    const key = renderKey({ spec, renderer: '0.3.0' });
    expect(renderKey({ spec: { ...spec, name: 'q' }, renderer: '0.3.0' })).not.toBe(key);
    expect(renderKey({ spec, renderer: '0.3.1' })).not.toBe(key);
    expect(renderKey({ spec, renderer: '0.3.0', serviceIds: ['a'] })).not.toBe(key);
  });

  it('treats the service selection as a set', () => {
    expect(renderKey({ spec, renderer: '1', serviceIds: ['b', 'a', 'a'] })).toBe(
      renderKey({ spec, renderer: '1', serviceIds: ['a', 'b'] }),
    );
  });
});
