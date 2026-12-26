import type { ResolveArgs } from '../types.js';
import { finishConflict } from '../conflicts.js';

/** `resolve`: finish a conflict: take places from the render, or keep your version */
export async function resolve(args: ResolveArgs): Promise<void> {
  finishConflict(args.file, args);
}
