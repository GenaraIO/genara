import { decode } from '@toon-format/toon';

// The null encodeAsToonIfShorter puts in a list of two or more where an item lacked the key; dropped, so a read equals the JSON one.
const dropFilledNulls = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map((item) => (value.length > 1 && item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).filter(([, field]) => field !== null).map(([key, field]) => [key, dropFilledNulls(field)])) : dropFilledNulls(item)));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, dropFilledNulls(field)]));
  return value;
};

/** A tool answer as a value: JSON, or TOON when mcp-core sent that because it was shorter. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests read answers like JSON.parse did
export const parseJsonOrToon = (text: string): any => {
  try {
    return JSON.parse(text);
  } catch {
    return dropFilledNulls(decode(text));
  }
};
