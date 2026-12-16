import type { DataTypeDefinition, TypeSemantics } from '../../core/vocabulary.js';

const base = (id: string, label: string, semantics: TypeSemantics, type: string, imports: string[] = []): DataTypeDefinition => ({
  id,
  label,
  semantics,
  source: 'core',
  mappings: { go: { type, ...(imports.length > 0 ? { imports } : {}) } },
});

/** The types a Go project has before any plugin; imports are module paths. NUMBER is a decimal: a float64 would round money. */
export const GO_VOCABULARY: DataTypeDefinition[] = [
  base('STRING', 'String', 'text', 'string'),
  base('NUMBER', 'Number', 'number', 'decimal.Decimal', ['github.com/shopspring/decimal']),
  base('BOOLEAN', 'Boolean', 'boolean', 'bool'),
  base('DATE', 'Date', 'temporal', 'time.Time', ['time']),
  base('BIGINT', 'BigInt', 'integer', 'int64'),
  base('UNKNOWN', 'Unknown', 'opaque', 'any'),
  base('INTEGER', 'Integer', 'integer', 'int32'),
  base('DOUBLE', 'Double', 'number', 'float64'),
];
