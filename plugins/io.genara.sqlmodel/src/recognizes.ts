import type { SpecTypeId } from './types';

// SQLModel subclasses pydantic's BaseModel, so the SHAPE is the same `annotation` one. It is a
// separate plugin because the field semantics are not: `table=True` and `Field(foreign_key=...)`
// are persistence, and pydantic has no business carrying them.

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
  module: 'sqlmodel',
  objectFns: ['SQLModel'],
  optionalMarkers: ['None', 'Optional'],
  arrayMarkers: ['list', 'List', 'Sequence', 'Iterable', 'Collection', 'set', 'Set', 'frozenset'],
  // SQLMODEL_TYPES maps INTEGER and BIGINT both onto `int`, NUMBER and DOUBLE both onto `float`.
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
  // The inverse of `constraintMappings['format:*']`: `uuid.UUID` reads as STRING plus `format: uuid`.
  // `date` is the DATE without a time of day (spec 9.27.0); the type itself comes from alsoReads.
  formats: { EmailStr: 'email', UUID: 'uuid', AnyUrl: 'url', date: 'date' },
  // The first four are pydantic's; the rest is what makes a column a column.
  unmappable: [
    'min_length',
    'max_length',
    'ge',
    'le',
    'pattern',
    'primary_key',
    'foreign_key',
    'index',
    'unique',
    'sa_column',
    'sa_relationship_kwargs',
  ],
};
