import type { PluginDevArgs } from '../types.js';

/**
 * `plugin dev`: live preview of a declarative plugin
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function pluginDev(args: PluginDevArgs): Promise<void> {
  void args;
  throw new Error("plugin dev is not implemented yet");
}
