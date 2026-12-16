import * as z from "zod/v4";

type Def = { type: string; innerType?: z.ZodType };
const OBJECT_TYPES = new Set(["array", "object", "record"]);

// Optional, nullable and default wrappers say nothing about the value: look through them.
function expectsObject(schema: z.ZodType): boolean {
  const def = (schema as unknown as { _zod: { def: Def } })._zod.def;
  if (OBJECT_TYPES.has(def.type)) return true;
  return def.innerType !== undefined && ["optional", "nullable", "default"].includes(def.type) && expectsObject(def.innerType);
}

/** Text that holds a JSON array or object becomes that value; anything else stays as sent, so zod still names the problem. */
export function parseJsonText(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const text = value.trim();
  if (!(text.startsWith("[") || text.startsWith("{"))) return value;
  try {
    return JSON.parse(text);
  } catch {
    return value;
  }
}

/** Small models send lists and objects as JSON text: every top-level field that expects one takes the text too. The listed schema stays the same. */
export function acceptJsonText<S extends z.ZodRawShape>(shape: S): S {
  return Object.fromEntries(Object.entries(shape).map(([key, field]) => [key, expectsObject(field as z.ZodType) ? z.preprocess(parseJsonText, field as z.ZodType) : field])) as S;
}
