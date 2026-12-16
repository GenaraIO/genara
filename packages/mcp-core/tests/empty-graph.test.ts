import { describe, expect, test } from 'bun:test';
import { emptyWorkflowGraph, GenaraApiError } from '../src/index';

describe('package entry', () => {
  test('hands out a fresh empty canvas each time', () => {
    const first = emptyWorkflowGraph();
    first.elements.a = {};
    expect(emptyWorkflowGraph()).toEqual({ elements: {}, connectors: {} });
  });

  test('keeps the status on an API error', () => {
    expect(new GenaraApiError(409, 'stale').status).toBe(409);
  });
});
