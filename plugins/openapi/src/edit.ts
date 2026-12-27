import type { AppUnit, PluginContext } from '@genara-io/plugin-sdk';

export type Edit = [from: string, to: string];

/** An app of a project, with what its document says about it. */
export type App = { unit: AppUnit; title: string; description: string };

/** Where every app serves its document and its page, whatever the framework. */
export const DOCUMENT_PATH = '/docs-json';
export const PAGE_PATH = '/docs';

/** Replaces texts a framework plugin is known to write; a missing one stops the render, since the document would be missing or open. */
export function replaceTexts(path: string, source: string, edits: Edit[]): string {
  return edits.reduce((text, [from, to]) => {
    if (text.split(from).length !== 2) throw new Error(`${path}: expected once: ${from.trim().split('\n')[0]}`);
    return text.replace(from, () => to);
  }, source);
}

export async function editFile(ctx: PluginContext, path: string, edits: Edit[]): Promise<void> {
  const source = await ctx.workspace.read(path);
  if (source === null) throw new Error(`${path} is missing`);
  await ctx.workspace.write(path, replaceTexts(path, source, edits));
}
