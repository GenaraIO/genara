import type { ModelConnectArgs } from '../types.js';
import { connectWords } from '../language.js';

/** `model connect`: connect a caller to what it calls, reads or writes */
export async function modelConnect(args: ModelConnectArgs): Promise<void> {
  await connectWords(args.end, args.projectId, args.flow);
}
