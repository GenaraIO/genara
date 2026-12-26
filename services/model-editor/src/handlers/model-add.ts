import type { ModelAddArgs } from '../types.js';
import { readLines } from '../apply.js';
import { applyAndPrint } from '../setup.js';

/** `model add`: add a thing of the model, or change the one of its name */
export async function modelAdd(args: ModelAddArgs): Promise<void> {
  await applyAndPrint(readLines({ add: [args.line] }), args.projectId, args.plan === true);
}
