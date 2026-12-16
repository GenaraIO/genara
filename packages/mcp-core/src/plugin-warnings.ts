export type PluginWarning = { plugin: string; message: string };

const WARN_PREFIX = 'warn: ';

/** Picks the lines a plugin logged with ctx.log('warn', …) out of a run's logs, keyed by plugin id. */
export const collectPluginWarnings = (logs: Record<string, string[]>): PluginWarning[] =>
  Object.entries(logs).flatMap(([plugin, lines]) =>
    lines.filter((line) => line.startsWith(WARN_PREFIX)).map((line) => ({ plugin, message: line.slice(WARN_PREFIX.length) })),
  );
