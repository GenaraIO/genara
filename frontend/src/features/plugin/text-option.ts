import type { TextPluginOption, TextsPluginOption } from "./types";

export type TextProblem = "too-long" | "format";

/** Why a value does not fit a text option, or null. The length goes first so the pattern never runs on long input. */
export const checkTextValue = (
  option: Pick<TextPluginOption | TextsPluginOption, "pattern" | "maxLength">,
  value: string,
): TextProblem | null => {
  if (value.length > option.maxLength) return "too-long";
  try {
    // The pattern must match the entire value, anchored at both ends.
    return new RegExp(`^(?:${option.pattern})$`).test(value) ? null : "format";
  } catch {
    return "format";
  }
};
