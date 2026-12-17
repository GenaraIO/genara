import { getUniqueGroupeName } from "../regex-group-name-generator";
import type { ComponentResultBuilder } from "@/types/component-result-builder";
/**
 * This is a helper function to create permutations from a list, to make certain lists of components, invariant to order
 *
 * @param array
 * @returns
 */
function permutations<T>(array: T[]): T[][] {
  if (array.length === 0) return [[]];
  return array.flatMap((item, i) =>
    permutations([...array.slice(0, i), ...array.slice(i + 1)]).map((p) => [
      item,
      ...p,
    ]),
  );
}

/**
 * Provides a function that renders 2 Versions of a Component depending on a condition
 * This will be deprecated in the feature and convertet to a switch statement
 * @param condition a boolean that controls output
 * @param componentTrue component that is renderd if condition=true
 * @param componentFalse component that is renderd if condition!==true
 * @returns
 */
export function genaraIfElse(
  condition: boolean,
  componentTrue: ComponentResultBuilder,
  componentFalse: ComponentResultBuilder,
) {
  let out = condition
    ? componentTrue().toString()
    : componentFalse().toString();
  let regexes = [
    condition ? componentTrue().regex.source : componentFalse().regex.source,
  ];
  const perms = permutations(regexes);
  const id = getUniqueGroupeName("ifcondition");
  const combinedRegexes = `(?<${id}>${perms
    .map((perm) => perm.join(""))
    .join("|")})`;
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
