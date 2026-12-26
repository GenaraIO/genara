import type { ModelDeleteArgs } from '../types.js';
import { readLines } from '../apply.js';
import { applyAndPrint } from '../setup.js';

/** `model delete`: delete a thing of the model */
export async function modelDelete(args: ModelDeleteArgs): Promise<void> {
  await applyAndPrint(readLines({ delete: [args.line] }), args.projectId, args.plan === true);
}
