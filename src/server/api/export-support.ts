import type { RenderToFolderResult } from '../../../lib/spec/render';

/** The plan of a dry render as the export page and the CLI list it: each file with what would happen to it. */
export function buildSpecPlanFiles(result: RenderToFolderResult) {
  return {
    folder: result.folder,
    unchanged: result.unchanged,
    files: [
      ...result.written.map((file) => ({ path: file, op: 'write' as const })),
      ...result.merged.map((file) => ({ path: file, op: 'merge' as const })),
      ...result.deleted.map((file) => ({ path: file, op: 'delete' as const })),
      ...result.conflicts.map((file) => ({ path: file, op: 'conflict' as const })),
    ],
    pluginSources: result.pluginSources,
  };
}
