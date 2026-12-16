import type { PluginContext, TransitionContext } from './context.js';

export type PluginModule = {
  apply(ctx: PluginContext): Promise<void> | void;
  /** Files for the step from one spec to the next (e.g. a migration); only under the manifest's appendPaths. */
  transition?(ctx: TransitionContext): Promise<void> | void;
};

/** Identity, like Vite's defineConfig — everything it buys happens in the editor. */
export const definePlugin = (module: PluginModule): PluginModule => module;
