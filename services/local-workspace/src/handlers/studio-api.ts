import type { StudioApiArgs } from '../types.js';
import { runApi } from '../extension.js';

/** `studio api`: the local API over stdin and stdout, for the other extensions */
export async function studioApi(args: StudioApiArgs): Promise<void> {
  void args;
  await runApi();
}
