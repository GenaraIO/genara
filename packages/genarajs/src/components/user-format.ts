import { getUniqueGroupeName } from "../regex-group-name-generator";
/**
 * TODO: Write docsstring
 */
export const userFormat = (): {
  toString(): string;
  // Match user-intended formatting whitespace: spaces, tabs, CRLF/LF newlines, and NBSPs
  // Note: use // if you want to include all Unicode whitespace categories
  regex: RegExp;
  id: string;
} => {
  const id = getUniqueGroupeName("userFormat");
  const regexPart = `(?<${id}>\\s*)`;
  return {
    toString() {
      return "";
    },
    // Match user-intended formatting whitespace: spaces, tabs, CRLF/LF newlines, and NBSPs
    // Note: use // if you want to include all Unicode whitespace categories
    regex: new RegExp(regexPart),
    id,
  };
};
