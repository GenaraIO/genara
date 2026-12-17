import type { SpecTypeId } from "./types";

// zod 4 moved string formats to the top level (`z.uuid()`, not `z.string().uuid()`); all of these
// carry `_zod.def.type === 'string'` (measured against 4.6.2 in libraries/spec-importer).
const STRING_FORMATS = [
  "base64",
  "base64url",
  "cidrv4",
  "cidrv6",
  "creditCard",
  "cuid",
  "cuid2",
  "e164",
  "emoji",
  "guid",
  "hex",
  "hostname",
  "httpUrl",
  "iban",
  "ipv4",
  "ipv6",
  "iso.duration",
  "iso.time",
  "jwt",
  "ksuid",
  "mac",
  "nanoid",
  "ulid",
  "url",
  "uuid",
  "uuidv4",
  "uuidv6",
  "uuidv7",
  "xid",
] as const;

/** EMAIL is io.genara.extended-types' type; the class-validator reader reads IsEmail the same way. */
type ReadType = SpecTypeId | "EMAIL";

export type Recognizes = {
  kind: "chain";
  module: string;
  root: string;
  objectFns: string[];
  namespaces: string[];
  optionalMarkers: string[];
  /** Names that mean "may be null"; `nullish` is in both lists. */
  nullableMarkers: string[];
  arrayMarkers: string[];
  constantSuffix: string;
  dtoFactories: string[];
  /** Two spec types render the same expression; this is the one a reader picks. */
  preferOnRead: Record<string, SpecTypeId>;
  /** Builders the table cannot yield by inversion. Keyed by builder name, `iso.date` for namespaced ones. */
  alsoReads: Record<string, ReadType>;
  /** Chain links that narrow the type they sit on. */
  refinements: Record<string, ReadType>;
  /** Builders that carry a JSON Schema format besides their type. */
  formats: Record<string, "date">;
};

// The reading direction (manifest `recognizes`). The importer builds its zod reader from it; its own table is the fallback.
export const RECOGNIZES: Recognizes = {
  kind: "chain",
  module: "zod",
  root: "z",
  objectFns: ["object", "strictObject", "looseObject"],
  namespaces: ["iso", "coerce"],
  optionalMarkers: ["optional", "nullish"],
  nullableMarkers: ["nullable", "nullish"],
  arrayMarkers: ["array"],
  constantSuffix: "Schema",
  dtoFactories: ["createZodDto"],
  preferOnRead: { "z.number()": "NUMBER" },
  alsoReads: {
    any: "UNKNOWN",
    enum: "STRING",
    literal: "STRING",
    "iso.date": "DATE",
    "iso.datetime": "DATE",
    int: "INTEGER",
    int32: "INTEGER",
    uint32: "INTEGER",
    int64: "BIGINT",
    uint64: "BIGINT",
    float32: "NUMBER",
    float64: "NUMBER",
    "coerce.string": "STRING",
    "coerce.number": "NUMBER",
    "coerce.boolean": "BOOLEAN",
    "coerce.bigint": "BIGINT",
    "coerce.date": "DATE",
    // The table writes the transform chain for DATE, which inversion cannot read back; plain z.date() still is one.
    date: "DATE",
    email: "EMAIL",
    ...Object.fromEntries(STRING_FORMATS.map((name) => [name, "STRING"] as const)),
  },
  refinements: { int: "INTEGER", email: "EMAIL" },
  // What the generator writes for a DATE without a time of day (spec 9.27.0).
  formats: { "iso.date": "date" },
};
