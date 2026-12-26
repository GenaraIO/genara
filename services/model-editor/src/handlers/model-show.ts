import type { ModelShowArgs } from '../types.js';
import { showModel } from '../language.js';

/** `model show`: print the model as the lines that make it */
export async function modelShow(args: ModelShowArgs): Promise<void> {
  await showModel(args.kind, args.name ?? [], args.projectId);
}
