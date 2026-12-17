import type { ComponentResult } from "./component-result";

export type WriteableChild = {
  type: "folder" | "file";
  name: ComponentResult;
  writeToDisk: (outputDir: string) => Promise<void>;
};
