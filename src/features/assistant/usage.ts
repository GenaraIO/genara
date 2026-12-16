import { translate } from "@/i18n";
import type { TokenUsage } from "./types";

// 1.2k rather than 1234: the exact count is noise, the order of magnitude is the point.
export function formatTokens(count: number): string {
  if (count < 1000) return String(count);
  const thousands = count / 1000;
  return `${thousands < 10 ? thousands.toFixed(1) : Math.round(thousands)}k`;
}

export function usageLabel(usage: TokenUsage): string {
  return translate("assistant", "usage", {
    in: formatTokens(usage.prompt),
    out: formatTokens(usage.completion),
    total: formatTokens(usage.total),
  });
}
