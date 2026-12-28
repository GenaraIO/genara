import type { PluginContext } from './context.js';
import { appliesTo } from './elements.js';
import type { FrameworkRuntime, LanguageRuntime, RuntimeProfile } from './manifest.js';

type RuntimeContext = Pick<PluginContext, 'specData' | 'plugins' | 'serviceId'>;
type Copy = RuntimeProfile['container']['copy'][number];

export type ServiceRuntime = { pluginId: string; runtime: RuntimeProfile };

/** Whether a plugin in the stack renders this service. */
export const rendersService = (ctx: RuntimeContext, pluginId: string, serviceId: string | undefined = ctx.serviceId): boolean =>
  ctx.plugins.has(pluginId) && serviceId !== undefined && appliesTo(ctx, pluginId, 'service', serviceId);

const dedupeCopies = (copies: Copy[]): Copy[] =>
  copies.filter(
    (copy, index) =>
      copies.findIndex((other) => other.from === copy.from && other.source === copy.source && other.target === copy.target) === index,
  );

/** The language's defaults with the framework's part on top; copies and ignores add up, env keys override. */
export function mergeRuntime(framework: FrameworkRuntime, language?: LanguageRuntime): RuntimeProfile {
  const toolchain = framework.toolchain ?? language?.toolchain;
  const test = framework.test ?? language?.test;
  const image = framework.container?.image ?? language?.container.image;
  if (!toolchain || !test || !image) {
    throw new Error(`the ${framework.language} framework needs its language plugin: no toolchain, test run or image of its own`);
  }

  const { entrypoint, cmd } = framework.container ?? {};
  if ((entrypoint === undefined) === (cmd === undefined)) {
    throw new Error(`the ${framework.language} framework must set exactly one of container.entrypoint and container.cmd`);
  }

  const builder = framework.container?.builder ?? language?.container.builder;
  const copy = dedupeCopies([...(language?.container.copy ?? []), ...(framework.container?.copy ?? [])]);
  if (!builder && copy.some((entry) => entry.from === 'build')) {
    throw new Error(`the ${framework.language} runtime copies from a build stage but has no builder`);
  }
  const env = { ...language?.container.env, ...framework.container?.env };

  return {
    language: framework.language,
    detect: framework.detect,
    toolchain,
    test,
    ...(framework.build ? { build: framework.build } : {}),
    container: {
      strategy: 'dockerfile',
      ...(builder ? { builder } : {}),
      image,
      ...(Object.keys(env).length > 0 ? { env } : {}),
      copy,
      ...(entrypoint ? { entrypoint } : { cmd }),
      ignore: [...new Set([...(language?.container.ignore ?? []), ...(framework.container?.ignore ?? [])])],
    },
    ...(framework.features ? { features: framework.features } : {}),
  };
}

/** The language plugin in the stack for this language; two for the same language would be a guess. */
function findLanguageRuntime(ctx: RuntimeContext, language: string): LanguageRuntime | undefined {
  const found = ctx.plugins
    .all()
    .filter((info) => info.manifest.contributes.languageRuntime?.language === language);
  if (found.length > 1) {
    const ids = found.map((info) => info.id).sort();
    throw new Error(`language ${language} is described by ${ids.join(' and ')}; keep one of them in the stack`);
  }
  return found[0]?.manifest.contributes.languageRuntime;
}

/** The framework plugin that renders a service and its merged runtime. */
export function findServiceRuntime(ctx: RuntimeContext, serviceId: string | undefined = ctx.serviceId): ServiceRuntime | undefined {
  const candidates = ctx.plugins
    .all()
    .filter((info) => info.manifest.contributes.runtime !== undefined && rendersService(ctx, info.id, serviceId));
  if (candidates.length > 1) {
    const ids = candidates.map((candidate) => candidate.id).sort();
    throw new Error(`service ${serviceId} is rendered by ${ids.join(' and ')}; a service has one framework`);
  }
  const [chosen] = candidates;
  if (!chosen) return undefined;
  const framework = chosen.manifest.contributes.runtime!;
  return { pluginId: chosen.id, runtime: mergeRuntime(framework, findLanguageRuntime(ctx, framework.language)) };
}
