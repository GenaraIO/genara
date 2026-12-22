import { definePlugin } from '@genara-io/plugin-sdk';

const readNames = (spec: { services?: Record<string, { name: string }> } | null): string[] => Object.values(spec?.services ?? {}).map((service) => service.name).sort();

export default definePlugin({
  async transition(ctx) {
    const now = readNames(ctx.specData);
    if (now.includes('boom')) throw new Error('service-log refuses a service named boom');
    if (ctx.before === null) return void (await ctx.workspace.write('log/0_init/step.txt', `init: ${now.join(', ')}\n`));
    const added = now.filter((name) => !readNames(ctx.before).includes(name));
    // The digits of the ISO time, to the second: 2026-12-22T16:00:00.000Z is 20261222160000.
    const stamp = new Date(ctx.specData.updatedAt as unknown as string).toISOString().replace(/\D/g, '').slice(0, 14);
    if (added.length > 0) await ctx.workspace.write(`log/${stamp}_${added.join('-')}/step.txt`, `added: ${added.join(', ')}\n`);
  },

  async apply(ctx) {
    await ctx.workspace.write('services.txt', `${readNames(ctx.specData).join('\n')}\n`);
  },
});
