// Plugins that still depend on genara/nestjs-service are loaded as if they depended on this one, until they move over.
export function asNestjs(raw: unknown): unknown {
  const manifest = raw as { dependencies?: Record<string, string>; extends?: Record<string, string> };
  const swap = (relations: Record<string, string> | undefined): Record<string, string> | undefined => {
    if (!relations || !('genara/nestjs-service' in relations)) return relations;
    const rest = Object.fromEntries(Object.entries(relations).filter(([id]) => id !== 'genara/nestjs-service'));
    return { ...rest, 'genara/nestjs': '^0.1.0' };
  };
  return { ...manifest, dependencies: swap(manifest.dependencies), extends: swap(manifest.extends) };
}
