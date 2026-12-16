import path from 'node:path';
import { startPreview, type PreviewOptions, type PreviewServer } from '../preview/server';

export type PluginDevOptions = { with: string[]; port: number };

/** Paths are taken relative to the working directory, like every other path the CLI accepts. */
export const resolvePluginDev = (root: string, dir: string, options: PluginDevOptions): PreviewOptions => ({
  dir: path.resolve(root, dir),
  others: options.with.map((other) => path.resolve(root, other)),
  port: options.port,
});

export function pluginDevCommand(root: string, dir: string, options: PluginDevOptions): PreviewServer {
  return startPreview(resolvePluginDev(root, dir, options));
}
