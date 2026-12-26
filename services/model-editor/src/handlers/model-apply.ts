import type { ModelApplyArgs } from '../types.js';
import { readModelFile } from '../apply.js';
import { applyAndPrint, pickModelFile } from '../setup.js';

/** `model apply`: apply the lines of a file: add, connect, disconnect, delete */
export async function modelApply(args: ModelApplyArgs): Promise<void> {
  await applyAndPrint(readModelFile(pickModelFile(args.file)), args.projectId, args.plan === true);
}
