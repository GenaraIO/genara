import type { WriteableChild } from "../types/writeable-child";

/**
 * The init function returns the root of the template tree. It is the same
 * shape `GenaraFolder` produces: a writeable folder exposing its children.
 */
export type RenderedFolder = WriteableChild & {
  type: "folder";
  children: WriteableChild[];
};
