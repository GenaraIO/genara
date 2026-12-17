import type { ComponentResultBuilder } from "@/types/component-result-builder";
import { getUniqueGroupeName } from "../regex-group-name-generator";
import { genaraToRegex, genaraToString } from "../genara-tag";
import { getFormatableRegexString } from "../formatable-regex";
/**
 * A for loop that creates a list of Components. Good for Regex generation and the possibility to change Order.
 * @param items the list of data you will iterate thru.
 * @param itemTemplate a component or a template String t`${model.field}``
 * @param seperator
 * @returns
 */
export function genaraFor<T extends any>(
  items: T[],
  itemTemplate: (...args: T[]) => ComponentResultBuilder,
  seperator?: string | ComponentResultBuilder,
) {
  let out = "";
  let regexes = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const result = itemTemplate(item)();
    out += result.toString();
    let tempRegex = result.regex.source;

    if (seperator && i < items.length - 1) {
      out += genaraToString(seperator);
      tempRegex += `(?:${getFormatableRegexString(genaraToRegex(seperator))})?`;
    }
    regexes.push(tempRegex);
  }
  const id = getUniqueGroupeName("forloop");
  const combinedRegexes = `(?<${id}>(?:${regexes.join("|")}){${items.length}})`;
  const regex = new RegExp(combinedRegexes, "g");
  return (): {
    toString(): string;
    regex: RegExp;
    id: string;
  } => ({
    toString(): string {
      return out;
    },
    regex,
    id,
  });
}
