export type RenderResult = {
  /** Absolute path of the directory the template was written into. */
  outputDir: string;
  /** Name of the rendered root folder, taken from the template tree. */
  rootName: string;
};
