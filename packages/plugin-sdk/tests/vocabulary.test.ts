import { describe, expect, it } from 'bun:test';
import type { PluginBundleV3 } from '../src/render/directives.js';
import { contributedDataTypes, handledFieldTypes } from '../src/render/vocabulary.js';

const bundle = (content: unknown, subTemplates: Record<string, { body: unknown }> = {}) =>
  ({ artifacts: [{ content }], subTemplates }) as unknown as PluginBundleV3;

describe('handledFieldTypes', () => {
  it('reads the types out of a match, single values and `in` lists alike, sorted', () => {
    const content = {
      kind: 'when',
      cases: [
        { condition: { 'field.type': 'string' }, then: 'z.string()' },
        { condition: { 'field.type': { in: ['int', 'float', 7] } }, then: 'z.number()' },
        { condition: { 'field.name': 'id' }, then: 'z.uuid()' },
        { condition: { 'field.type': { not: 'x' } }, then: 'x' },
      ],
    };
    expect(handledFieldTypes(bundle(content))).toEqual({ handled: ['float', 'int', 'string'], hasFallback: false });
  });

  it('counts an otherwise as fallback only when the chain branches on the type', () => {
    const typed = { kind: 'when', cases: [{ condition: { 'field.type': 'bool' }, then: 'b' }], otherwise: 'z.unknown()' };
    expect(handledFieldTypes(bundle(typed)).hasFallback).toBe(true);
    const untyped = { kind: 'when', cases: [{ condition: { 'field.name': 'id' }, then: 'i' }], otherwise: 'x' };
    expect(handledFieldTypes(bundle(untyped)).hasFallback).toBe(false);
  });

  it('looks inside concat, forEach (body and empty), indent and sub-templates', () => {
    const when = (type: string) => ({ kind: 'when', cases: [{ condition: { 'field.type': type }, then: type }] });
    const content = {
      kind: 'concat',
      parts: ['head', { kind: 'forEach', body: when('a'), empty: when('b') }, { kind: 'indent', body: when('c') }, { kind: 'var' }],
    };
    expect(handledFieldTypes(bundle(content, { field: { body: when('d') } })).handled).toEqual(['a', 'b', 'c', 'd']);
  });

  it('answers nothing for a bundle without artifacts or templates', () => {
    expect(handledFieldTypes({} as PluginBundleV3)).toEqual({ handled: [], hasFallback: false });
    expect(handledFieldTypes(bundle(undefined))).toEqual({ handled: [], hasFallback: false });
  });
});

describe('contributedDataTypes', () => {
  it('keeps only declared types with a string id', () => {
    expect(
      contributedDataTypes({ dataTypes: [{ id: 'email', label: 'Email' }, { label: 'no id' }, { id: 5 }, null, 'x'] }),
    ).toEqual([{ id: 'email', label: 'Email' }]);
  });

  it('answers an empty list for anything that is not a dataTypes array', () => {
    for (const input of [undefined, null, {}, { dataTypes: 'email' }]) expect(contributedDataTypes(input)).toEqual([]);
  });
});
