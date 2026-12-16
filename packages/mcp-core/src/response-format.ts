import { encode } from "@toon-format/toon";
import * as z from "zod/v4";

export type ResponseFormat = "concise" | "detailed";

// No description of its own: it repeats on most tools, so SERVER_INSTRUCTIONS explains it once.
export const responseFormatField = z.enum(["concise", "detailed"]).optional();

// A tool whose answer only confirms a deletion: delete_x, remove_x, unlink_x; other names do not match.
const CONFIRMING_TOOL = /^(delete|remove|unlink)_/;

// Answers that are prose or a handful of fixed fields: nothing for concise to trim.
const UNTRIMMED_TOOLS = new Set(["help", "whoami"]);

/** Whether a tool takes responseFormat: its answer is JSON with something to trim. */
export const offersResponseFormat = (name: string): boolean => !UNTRIMMED_TOOLS.has(name) && !CONFIRMING_TOOL.test(name);

// A timestamp key: camelCase ending in At, such as createdAt or lastUsedAt; "format" or "stat" do not match.
const TIMESTAMP_KEY = /^[a-z][A-Za-z]*At$/;

const LONG_TEXT_KEYS = new Set(["description", "details"]);

// The keys a follow-up call needs from an object nested two levels deep; everything else of it goes.
const IDENTIFYING_KEYS = new Set([
  "id",
  "name",
  "slug",
  "key",
  "label",
  "type",
  "kind",
  "method",
  "path",
  "from",
  "to",
  "pluginId",
  "version",
  "enabled",
  "serviceId",
  "dataTypeId",
  "tableId",
  "columnId",
  "databaseId",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Depth counts objects only, so the items of a top-level list are as deep as a single answer object.
function shapeValue(value: unknown, depth: number): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item) => shapeValue(item, depth));
    return items.filter((item) => !(isRecord(item) && Object.keys(item).length === 0));
  }
  if (!isRecord(value)) return value;
  const kept: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (LONG_TEXT_KEYS.has(key) || TIMESTAMP_KEY.test(key)) continue;
    if (depth >= 2 && !IDENTIFYING_KEYS.has(key)) continue;
    kept[key] = shapeValue(field, isRecord(field) || Array.isArray(field) ? depth + 1 : depth);
  }
  return kept;
}

/** The concise form of a JSON answer: no long texts, no timestamps, objects deeper than two levels cut to their ids and names. */
export const buildConciseValue = (value: unknown): unknown => shapeValue(value, 0);

type TextAnswer = { content: { type: "text"; text: string }[]; isError?: boolean };

const NOT_JSON = Symbol("not JSON");

// One text block of JSON that is not an error; anything else answers NOT_JSON and stays as it is.
function parseJsonAnswer(answer: TextAnswer): unknown {
  const first = answer.content[0];
  if (answer.isError || answer.content.length !== 1 || !first) return NOT_JSON;
  try {
    return JSON.parse(first.text) as unknown;
  } catch {
    return NOT_JSON;
  }
}

/** Applies the concise form to a tool answer; an error, or text that is not JSON, stays as it is. */
export function shapeAnswer<A extends TextAnswer>(answer: A, concise: (value: unknown) => unknown = buildConciseValue): A {
  const value = parseJsonAnswer(answer);
  if (value === NOT_JSON) return answer;
  return { ...answer, content: [{ type: "text" as const, text: JSON.stringify(concise(value)) }] };
}

// Characters overstate what TOON saves in tokens: up to 10 % fewer characters can still cost more tokens.
const TOON_MAX_SHARE = 0.9;

const isFlatRecord = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) && Object.values(value).every((field) => field === null || typeof field !== "object");

// TOON tabulates a list only when every item has the same keys; the slim answers drop empty fields, so one gap breaks the table.
function fillMissingKeysWithNull(value: unknown): unknown {
  if (Array.isArray(value)) {
    if (value.length < 2 || !value.every(isFlatRecord)) return value.map(fillMissingKeysWithNull);
    const keys = [...new Set(value.flatMap((item) => Object.keys(item)))];
    return value.map((item) => Object.fromEntries(keys.map((key) => [key, key in item ? item[key] : null])));
  }
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, fillMissingKeysWithNull(field)]));
}

/** The shorter text of a JSON answer: TOON when it is clearly shorter, otherwise the JSON unchanged. Errors and prose stay as they are. */
export function encodeAsToonIfShorter<A extends TextAnswer>(answer: A): A {
  const value = parseJsonAnswer(answer);
  if (typeof value !== "object" || value === null) return answer;
  const json = answer.content[0]!.text;
  const plain = encode(value);
  const filled = encode(fillMissingKeysWithNull(value));
  const toon = filled.length < plain.length ? filled : plain;
  if (toon === "" || toon.length > json.length * TOON_MAX_SHARE) return answer;
  return { ...answer, content: [{ type: "text" as const, text: toon }] };
}
