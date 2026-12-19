import type { ExtensionListArgs } from '../types.js';

/**
 * `extension list`: the installed extensions, their packages and where they were found
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function extensionList(args: ExtensionListArgs): Promise<void> {
  void args;
  throw new Error("extension list is not implemented yet");
}
