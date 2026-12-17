import { describe, expect, test } from 'bun:test';
import { resolveScope, type ScopeKind } from '@genara-io/plugin-sdk';
import { listPluginIds, readManifest } from './catalog';

// The rule written out on its own, from what the drawer showed before the manifest could say it: services of a
// service plugin (or a project plugin that declares the service scope itself: it writes an app per service), the databases a
// persistence offer binds per database, the jobs of a job runtime, the tool of an external tool.
const derive = (manifest: ReturnType<typeof readManifest>): ScopeKind[] => {
  const { persistence, jobRuntimes, externalTool } = manifest.contributes;
  const kinds: ScopeKind[] = [];
  if (manifest.target === 'service' || (manifest.target === 'project' && manifest.scope?.includes('service'))) kinds.push('service');
  if (persistence?.some((offer) => offer.binding === 'database')) kinds.push('database');
  if (jobRuntimes && jobRuntimes.length > 0) kinds.push('job');
  if (externalTool) kinds.push('tool');
  return kinds;
};

describe('the scope of every catalog plugin', () => {
  for (const id of listPluginIds()) {
    test(`${id} resolves to what its target and contributions derive`, () => {
      const manifest = readManifest(id);
      expect(resolveScope(manifest)).toEqual(derive(manifest));
    });
  }
});
