import type { DiffArgs } from '../types.js';
import { showDiff } from '../hand-edits.js';

/** `diff`: show what is written by hand: the methods you changed in the files of the render, and your own files */
export async function diff(args: DiffArgs): Promise<void> {
  await showDiff(args.file);
}
