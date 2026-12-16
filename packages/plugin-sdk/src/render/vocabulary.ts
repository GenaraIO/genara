import type { ArtifactSpec, ContentNode, PluginBundleV3 } from './directives.js';

/**
 * Which field types a bundle actually handles, read out of its own conditions. A `match` compiles
 * to a `when` chain over `field.type`, so the set of cases *is* the list of types the plugin
 * knows — no second declaration to keep in sync, and it updates the moment the author edits the
 * table.
 */
export function handledFieldTypes(bundle: PluginBundleV3): {
  /** Types named in a condition on `field.type`. */
  handled: string[];
  /** True when some branch covers the rest, so an unknown type still renders something. */
  hasFallback: boolean;
} {
  const handled = new Set<string>();
  let hasFallback = false;

  const visit = (node: ContentNode | undefined): void => {
    if (node === undefined || typeof node === 'string') return;

    switch (node.kind) {
      case 'when':
        for (const entry of node.cases) {
          const value = entry.condition['field.type'];
          if (typeof value === 'string') handled.add(value);
          else if (value && typeof value === 'object' && 'in' in value) {
            for (const option of value.in) if (typeof option === 'string') handled.add(option);
          }
          visit(entry.then);
        }
        if (node.otherwise !== undefined) {
          // Only a chain that branches on the type at all can be said to have a type fallback.
          if (node.cases.some((entry) => 'field.type' in entry.condition)) hasFallback = true;
          visit(node.otherwise);
        }
        return;

      case 'concat':
        node.parts.forEach(visit);
        return;

      case 'forEach':
        visit(node.body);
        visit(node.empty);
        return;

      case 'indent':
        visit(node.body);
        return;

      default:
        return;
    }
  };

  for (const artifact of bundle.artifacts ?? []) visit((artifact as ArtifactSpec).content);
  for (const template of Object.values(bundle.subTemplates ?? {})) visit(template.body);

  return { handled: [...handled].sort(), hasFallback };
}

export type ContributedDataType = { id: string; label?: string; semantics?: string };

/** Types the plugin adds to the vocabulary, as declared in the manifest. */
export function contributedDataTypes(contributes: unknown): ContributedDataType[] {
  const raw = (contributes as { dataTypes?: unknown })?.dataTypes;
  if (!Array.isArray(raw)) return [];

  return raw.filter(
    (entry): entry is ContributedDataType =>
      typeof entry === 'object' && entry !== null && typeof (entry as { id: unknown }).id === 'string',
  );
}
