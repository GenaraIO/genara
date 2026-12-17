import { describe, expect, test } from 'bun:test';
import { listPluginIds, readManifest } from './catalog';

// The SDK already rejects an unknown name; this makes the field itself required for the catalog.
describe('the icon of every catalog plugin', () => {
  for (const id of listPluginIds()) {
    test(`${id} names its icon`, () => {
      expect(readManifest(id).icon).toBeString();
    });
  }
});
