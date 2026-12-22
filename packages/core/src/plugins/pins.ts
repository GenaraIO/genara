/** The registry pin of a plugin path: the path itself for the usual two segments, else the namespace segments joined by dashes. */
export function buildArtifactId(pluginPath: string): string {
  const segments = pluginPath.split('/');
  if (segments.length <= 2) return pluginPath;
  return `${segments.slice(0, -1).join('-')}/${segments[segments.length - 1]}`;
}

const nameOf = (id: string): string => id.slice(id.lastIndexOf('/') + 1);

/**
 * The plugin id among `ids` that a spec pin names: the same id, else the only one of the same name. The platform pins
 * a plugin under its namespace's id, `<namespace id>/nestjs`, where the folder of plugins has it as genara/nestjs.
 */
export function matchPin(pin: string, ids: string[]): string | undefined {
  if (ids.includes(pin)) return pin;
  const same = ids.filter((id) => nameOf(id) === nameOf(pin));
  return same.length === 1 ? same[0] : undefined;
}

/** The plugins with the platform pin that names them as their registry id (artifactId), and the ids of those so matched. */
export function pinLocalPlugins<T extends { manifest: { id: string }; artifactId?: string }>(pins: string[], plugins: T[]): { plugins: T[]; matched: string[] } {
  const ids = plugins.map((plugin) => plugin.manifest.id);
  const pinOf = new Map<string, string>();
  for (const pin of pins) {
    const id = matchPin(pin, ids);
    if (id && id !== pin) pinOf.set(id, pin);
  }
  const matched = plugins.filter((plugin) => pinOf.has(plugin.manifest.id) && !plugin.artifactId).map((plugin) => plugin.manifest.id);
  return { plugins: plugins.map((plugin) => (matched.includes(plugin.manifest.id) ? { ...plugin, artifactId: pinOf.get(plugin.manifest.id) } : plugin)), matched };
}
