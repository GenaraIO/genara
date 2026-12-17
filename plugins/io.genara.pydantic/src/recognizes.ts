import type { SpecTypeId } from './types';

// The reading direction (manifest `recognizes`, SDK >= 0.1.20). What Pydantic looks like in
// foreign code is this plugin's knowledge — the spec-importer holds one reader per SHAPE, never
// one per plugin, so a third-party plugin of the same shape needs no change there.
//
// `annotation` rather than `chain` or `decorator`: in Pydantic the bare type annotation IS the
// schema. There is nothing to walk and no decorator to read.

export type Recognizes = {
  kind: 'annotation';
  module: string;
  /** Base classes that make a class a model. A project's own base counts once it extends one. */
  objectFns: readonly string[];
  /** The union member that means "may be absent" — `str | None`. */
  optionalMarkers: readonly string[];
  /** Generics whose element type the spec carries as an array. `tuple` is a shape, not a list. */
  arrayMarkers: readonly string[];
  /** Two spec types render the same Python name; this is the one a reader picks. */
  preferOnRead: Readonly<Record<string, SpecTypeId>>;
  /** Annotations the table cannot yield by inversion, because the generator never writes them. */
  alsoReads: Readonly<Record<string, SpecTypeId>>;
  /** Annotations that carry a JSON Schema `format` besides their type: formats are constraints, not types. */
  formats: Readonly<Record<string, 'email' | 'uuid' | 'url' | 'date'>>;
  /** `Field()` keywords the spec cannot hold. Reported against the field, never dropped. */
  unmappable: readonly string[];
};

export const RECOGNIZES: Recognizes = {
  kind: 'annotation',
  module: 'pydantic',
  objectFns: ['BaseModel', 'RootModel'],
  optionalMarkers: ['None', 'Optional'],
  arrayMarkers: ['list', 'List', 'Sequence', 'Iterable', 'Collection', 'set', 'Set', 'frozenset'],
  // PYDANTIC_TYPES maps INTEGER and BIGINT both onto `int`, NUMBER and DOUBLE both onto `float`.
  // Without these two lines the inverse would pick whichever was written first.
  preferOnRead: { int: 'INTEGER', float: 'NUMBER' },
  alsoReads: {
    date: 'DATE',
    UUID: 'STRING',
    EmailStr: 'STRING',
    Decimal: 'NUMBER',
    object: 'UNKNOWN',
    bytes: 'UNKNOWN',
    AnyUrl: 'STRING',
  },
  // The inverse of `constraintMappings['format:*']`: `EmailStr` reads as STRING plus `format: email`.
  // `date` is the DATE without a time of day (spec 9.27.0); the type itself comes from alsoReads.
  formats: { EmailStr: 'email', UUID: 'uuid', AnyUrl: 'url', date: 'date' },
  unmappable: [
    'min_length',
    'max_length',
    'ge',
    'gt',
    'le',
    'lt',
    'multiple_of',
    'pattern',
    'max_digits',
    'decimal_places',
  ],
};
