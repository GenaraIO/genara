import type { ServeApiArgs } from '../types.js';
import { runApi } from '../extension.js';

/**
 * `serve api`: the local API over stdin and stdout, for the other extensions
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function serveApi(args: ServeApiArgs): Promise<void> {
  void args;
  await runApi();
}
