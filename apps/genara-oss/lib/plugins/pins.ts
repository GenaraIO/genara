/** The registry pin of a plugin path: the path itself for the usual two segments, else the namespace segments joined by dashes. */
export function buildArtifactId(pluginPath: string): string {
  const segments = pluginPath.split('/');
  if (segments.length <= 2) return pluginPath;
  return `${segments.slice(0, -1).join('-')}/${segments[segments.length - 1]}`;
}
