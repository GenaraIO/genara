import type { ModelDisconnectArgs } from '../types.js';
import { disconnectWords } from '../language.js';

/** `model disconnect`: take a connection away */
export async function modelDisconnect(args: ModelDisconnectArgs): Promise<void> {
  await disconnectWords(args.end, args.projectId);
}
