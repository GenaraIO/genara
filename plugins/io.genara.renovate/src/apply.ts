import { definePlugin } from '@genara-io/plugin-sdk';

export const RENOVATE_PATH = 'renovate.json5';

const RANGE_STRATEGIES = ['bump', 'replace', 'auto', 'pin'];

const readRangeStrategy = (value: unknown): string =>
  typeof value === 'string' && RANGE_STRATEGIES.includes(value) ? value : 'bump';

const readList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '') : [];

// Top-level keys on separate lines with each value inline, so the default stays the three-key file it always was.
export function renderRenovateConfig(options: Record<string, unknown>): string {
  const schedule = readList(options.schedule);
  const timezone = typeof options.timezone === 'string' ? options.timezone.trim() : '';
  const labels = readList(options.labels);
  const ignorePaths = readList(options.ignorePaths);
  const limit = typeof options.prConcurrentLimit === 'number' ? options.prConcurrentLimit : 0;

  const entries: [string, unknown][] = [
    ['$schema', 'https://docs.renovatebot.com/renovate-schema.json'],
    ['extends', ['config:recommended']],
    ['rangeStrategy', readRangeStrategy(options.rangeStrategy)],
  ];
  if (schedule.length > 0) entries.push(['schedule', schedule]);
  if (schedule.length > 0 && timezone !== '') entries.push(['timezone', timezone]);
  if (options.automerge === true) entries.push(['automerge', true]);
  if (labels.length > 0) entries.push(['labels', labels]);
  if (ignorePaths.length > 0) entries.push(['ignorePaths', ignorePaths]);
  if (limit > 0) entries.push(['prConcurrentLimit', limit]);

  const lines = entries.map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`);
  return `{\n${lines.join(',\n')}\n}\n`;
}

export default definePlugin({
  async apply(ctx) {
    await ctx.workspace.write(RENOVATE_PATH, renderRenovateConfig(ctx.config.options));
  },
});
