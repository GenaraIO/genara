import { dedent } from "../formatting/dedent";
import { getUniqueGroupeName } from "../regex-group-name-generator";
/**
 * TODO: Write docsstring
 */
export const userCode = (
  defauld: string = "//User Defined Code Section, You can edit this",
) => {
  return (): {
    toString(): string;
    regex: RegExp;
    id: string;
  } => {
    const id = getUniqueGroupeName("userCode");
    const regexPart = `(?<${id}>(?:.|\n)*?)`;

    return {
      toString(): string {
        return dedent`${defauld}`;
      },
      regex: new RegExp(regexPart),
      id,
    };
  };
};
