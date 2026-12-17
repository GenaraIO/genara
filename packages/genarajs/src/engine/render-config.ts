export type RenderConfig = {
  /** Allow rendering into a target directory that already has content. */
  override?: boolean;
  /** Rename the target directory so its name matches the template root. */
  renameRootFolder?: boolean;
};
