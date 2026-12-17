export function getFormatableRegexString(regexString: string): string {
  let result = regexString.replace(/\s+/g, "\\s+");
  return result;
}
