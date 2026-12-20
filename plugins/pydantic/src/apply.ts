import { definePlugin, rendersService } from '@genara-io/plugin-sdk';
import { EMAIL_REQUIREMENT, REQUIREMENT } from './types';

// A requirement line's package name: everything before the first version operator or space.
const PACKAGE_NAME = /[<>=!~ ]/;

/**
 * The first declaration style outside TypeScript, and the reason it is this small: the language
 * itself already ships in the SDK (declaration/languages/python), so a new one costs a manifest.
 *
 * No framework plugin depends on this yet — nothing renders services/<name>/*.py today, which is
 * why `dependencies` is empty where the TypeScript validators name io.genara.nestjs-service. What
 * this program does write is the one file a Python service always has.
 */
export default definePlugin({
  async apply(ctx) {
    const name = (ctx.specData.services ?? {})[ctx.serviceId!]?.name;
    if (!name) throw new Error(`unknown service id ${ctx.serviceId}`);
    // In a mixed project a TypeScript service gets no requirements.txt.
    if (ctx.plugins.has('genara/fastapi') && !rendersService(ctx, 'genara/fastapi')) return;

    // Append, not own: a validator merges into the framework's manifest file here as it does in
    // package.json. Line-wise because requirements.txt has no merge semantics of its own.
    const path = `services/${name}/requirements.txt`;
    const existing = (await ctx.workspace.read(path)) ?? '';
    const lines = existing.split('\n').filter((line) => line.trim().length > 0);
    const present = new Set(lines.map((line) => line.split(PACKAGE_NAME)[0]));
    const usesEmail = Object.values(ctx.specData.fields ?? {}).some((field) => field.constraints?.format === 'email');
    const missing = [REQUIREMENT, ...(usesEmail ? [EMAIL_REQUIREMENT] : [])].filter(
      (requirement) => !present.has(requirement.split(PACKAGE_NAME)[0]),
    );
    if (missing.length === 0) return;

    await ctx.workspace.write(path, [...lines, ...missing].sort().join('\n') + '\n');
  },
});
