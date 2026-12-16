/** What a plugin installation can be limited to, in the order the drawer shows the selections. */
export const SCOPE_KINDS: readonly ['service', 'database', 'job', 'tool'] = ['service', 'database', 'job', 'tool'];
export type ScopeKind = (typeof SCOPE_KINDS)[number];

/**
 * The selections a plugin offers: its own `scope` when it declares one, else derived from what it
 * contributes, so a manifest without the field behaves as before.
 */
/** The manifest fields the scope is derived from; structural, so this module does not depend on the manifest schema. */
export type ScopeSource = {
  scope?: readonly ScopeKind[];
  target?: string;
  contributes: {
    jobRuntimes?: readonly unknown[];
    externalTool?: unknown;
    persistence?: readonly { binding: string }[];
  };
};

export function resolveScope(manifest: ScopeSource): ScopeKind[] {
  if (manifest.scope !== undefined) return [...manifest.scope];
  const { jobRuntimes, externalTool, persistence } = manifest.contributes;
  return [
    ...(manifest.target === 'service' ? (['service'] as const) : []),
    ...(persistence?.some((offer) => offer.binding === 'database') ? (['database'] as const) : []),
    ...(jobRuntimes && jobRuntimes.length > 0 ? (['job'] as const) : []),
    ...(externalTool ? (['tool'] as const) : []),
  ];
}
