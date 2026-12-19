import type { EnumKind } from "@core/schemas/enum";

export type PastedMember = { name: string; value: string };

const MAX_LENGTH = 100;
// Combining marks left behind by NFD, so "Côte" keeps its letters as "Cote".
const COMBINING_MARKS = /[̀-ͯ]/g;
// Apostrophes vanish inside a word: "d’Ivoire" reads as "dIvoire" is worse than "d Ivoire", so they become a space.
const APOSTROPHES = /['’`]/g;
// Anything a member name may not hold (letters, digits, spaces, dashes, underscores, dots stay).
const NAME_UNSAFE = /[^a-zA-Z0-9\s\-_.]+/g;
// Runs of whitespace, collapsed to one space.
const SPACES = /\s+/g;
// Anything but a letter or digit, so "in transit" and "in-transit" both become IN_TRANSIT.
const VALUE_UNSAFE = /[^a-zA-Z0-9]+/g;
// Underscores at either end left over from cleaning.
const EDGE_UNDERSCORES = /^_+|_+$/g;
// A lower-case letter or digit followed by an upper-case one: the seam inside "inTransit".
const CAMEL_SEAM = /([a-z0-9])([A-Z])/g;
// Separators that split words in a raw entry: underscores and dashes.
const WORD_SEPARATORS = /[_-]+/g;
// Whole numbers with an optional sign, the only values a number enum stores.
const WHOLE_NUMBER = /^-?\d{1,15}$/;
// A line that pairs a value with a label: "value = Label", or a tab from a spreadsheet.
const PAIR_SEPARATOR = /\t|\s=\s/;
// Line breaks of any platform.
const LINE_BREAK = /\r?\n/;

const stripMarks = (text: string) => text.normalize("NFD").replace(COMBINING_MARKS, "");

/** A label that satisfies the member-name rule: accents dropped, other symbols turned into spaces. */
export function formatMemberName(text: string): string {
  return stripMarks(text)
    .replace(APOSTROPHES, " ")
    .replaceAll("&", " and ")
    .replace(NAME_UNSAFE, " ")
    .replace(SPACES, " ")
    .trim()
    .slice(0, MAX_LENGTH);
}

/** "in transit", "inTransit" or "in-transit" as IN_TRANSIT. */
export function formatStoredValue(text: string): string {
  return stripMarks(text)
    .replace(CAMEL_SEAM, "$1_$2")
    .replace(VALUE_UNSAFE, "_")
    .replace(EDGE_UNDERSCORES, "")
    .toUpperCase()
    .slice(0, MAX_LENGTH);
}

/** "IN_TRANSIT" or "inTransit" as "In transit". */
export function formatLabel(text: string): string {
  const words = text
    .replace(CAMEL_SEAM, "$1 $2")
    .replace(WORD_SEPARATORS, " ")
    .trim()
    .toLowerCase();
  return formatMemberName(words.charAt(0).toUpperCase() + words.slice(1));
}

// Comma-separated lists split into entries; a paired line stays whole, its label may hold a comma.
const splitEntries = (text: string): string[] =>
  text
    .split(LINE_BREAK)
    .flatMap((line) => (PAIR_SEPARATOR.test(line) ? [line] : line.split(",")))
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

function readTextEntry(entry: string, keepValues: boolean): PastedMember {
  const [left, ...rest] = entry.split(PAIR_SEPARATOR);
  const label = rest.join(" ").trim();
  if (label) return { value: left!.trim().slice(0, MAX_LENGTH), name: formatMemberName(label) };
  return {
    value: keepValues ? entry.slice(0, MAX_LENGTH) : formatStoredValue(entry),
    name: formatLabel(entry),
  };
}

function readNumberEntry(entry: string, next: () => number): PastedMember {
  const [left, ...rest] = entry.split(PAIR_SEPARATOR);
  const label = rest.join(" ").trim();
  const head = left!.trim();
  if (label && WHOLE_NUMBER.test(head)) return { value: head, name: formatMemberName(label) };
  if (WHOLE_NUMBER.test(entry)) return { value: entry, name: entry };
  return { value: String(next()), name: formatLabel(entry) };
}

/**
 * Typed or pasted text as members, cleaned up; values already taken and repeats are left out.
 * `keepValues` stores text exactly as written, for a column whose rows already hold those values.
 */
export function parsePastedValues(
  text: string,
  kind: EnumKind,
  taken: string[] = [],
  { keepValues = false } = {},
): PastedMember[] {
  const seen = new Set(taken);
  const numbers = taken.map(Number).filter(Number.isInteger);
  let counter = numbers.length > 0 ? Math.max(...numbers) : 0;
  const next = () => {
    do counter += 1;
    while (seen.has(String(counter)));
    return counter;
  };
  const members: PastedMember[] = [];
  for (const entry of splitEntries(text)) {
    const member =
      kind === "number" ? readNumberEntry(entry, next) : readTextEntry(entry, keepValues);
    if (!member.value || seen.has(member.value)) continue;
    seen.add(member.value);
    members.push({ value: member.value, name: member.name || member.value });
  }
  return members;
}
