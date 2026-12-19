import { isValidTypeScriptIdentifier } from "@core/utils/typeScriptIdentifier";
import type { PrefilledField } from "../../types";

/** Why a value got a plainer type than it seems to have. */
export type InferredNote = "nested" | "null" | "emptyList" | "mixedList";

export type InferredField = {
  field: PrefilledField;
  note?: InferredNote;
  skip?: "invalidName" | "duplicate";
};

export type JsonFieldsResult =
  | { kind: "empty" }
  | { kind: "invalid" }
  | { kind: "notObject" }
  | { kind: "fields"; fields: InferredField[] };

type Scalar = { type: string; note?: InferredNote };

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readScalarType(value: unknown): Scalar {
  if (typeof value === "string") return { type: "string" };
  if (typeof value === "number") return { type: Number.isInteger(value) ? "integer" : "double" };
  if (typeof value === "boolean") return { type: "boolean" };
  if (value === null || value === undefined) return { type: "string", note: "null" };
  return { type: "string", note: "nested" };
}

// One item type for the whole list; whole and decimal numbers together are decimals.
function readListType(items: unknown[]): Scalar {
  if (items.length === 0) return { type: "string", note: "emptyList" };
  const scalars = items.map(readScalarType);
  const types = new Set(scalars.map((scalar) => scalar.type));
  if (types.size === 1) return scalars[0]!;
  if (types.size === 2 && types.has("integer") && types.has("double")) return { type: "double" };
  return { type: "string", note: "mixedList" };
}

function inferField(name: string, value: unknown): Omit<InferredField, "skip"> {
  const isArray = Array.isArray(value);
  const { type, note } = isArray ? readListType(value) : readScalarType(value);
  return { field: { name, type, isRequired: false, isArray }, ...(note ? { note } : {}) };
}

// A pasted list of records stands for its first record.
function pickRecord(value: unknown): Record<string, unknown> | undefined {
  if (isPlainObject(value)) return value;
  if (Array.isArray(value) && isPlainObject(value[0])) return value[0];
  return undefined;
}

/** The fields a pasted JSON object describes; names the form already has are marked, not added twice. */
export function parseJsonFields(text: string, existingNames: string[] = []): JsonFieldsResult {
  if (!text.trim()) return { kind: "empty" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: "invalid" };
  }
  const record = pickRecord(parsed);
  if (!record || Object.keys(record).length === 0) return { kind: "notObject" };

  const taken = new Set(existingNames.map((name) => name.trim()));
  const fields = Object.entries(record).map(([name, value]): InferredField => {
    const inferred = inferField(name, value);
    if (!isValidTypeScriptIdentifier(name)) return { ...inferred, skip: "invalidName" };
    if (taken.has(name)) return { ...inferred, skip: "duplicate" };
    return inferred;
  });
  return { kind: "fields", fields };
}
