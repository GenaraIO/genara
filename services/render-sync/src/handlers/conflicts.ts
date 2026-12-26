import type { ConflictsArgs } from '../types.js';
import { showConflicts } from '../conflicts.js';

/** `conflicts`: show each place where your edits and the last render meet */
export async function conflicts(args: ConflictsArgs): Promise<void> {
  showConflicts(args.file);
}
