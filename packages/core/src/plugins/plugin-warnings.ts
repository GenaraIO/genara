/** A warning of a render: from a plugin (its id), or from the model itself (no plugin). A note may stay as it is: a pull does not count it. */
export type PluginWarning = { plugin?: string; message: string; isNote?: true };

export const WARN_PREFIX = 'warn: ';

/** Picks the lines a plugin logged with ctx.log('warn', …) out of a run's logs, keyed by plugin id. */
export const collectPluginWarnings = (logs: Record<string, string[]>): PluginWarning[] =>
  Object.entries(logs).flatMap(([plugin, lines]) =>
    lines.filter((line) => line.startsWith(WARN_PREFIX)).map((line) => ({ plugin, message: line.slice(WARN_PREFIX.length) })),
  );
