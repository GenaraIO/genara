import type { ComponentResult } from "@/types/component-result";
import { getUniqueGroupeName } from "../regex-group-name-generator";

/**
 * Indicates in the template, that here, ai is safe to generate code
 * @returns  ComponentResult
 */
export const aiGeneratedCode = (): ComponentResult => {
  const id = getUniqueGroupeName("aiGeneratedCode");
  return {
    toString() {
      return "// AI-generated code goes here";
    },
    regex: new RegExp(`(?<${id}>.*?)`),
    id,
  };
};
