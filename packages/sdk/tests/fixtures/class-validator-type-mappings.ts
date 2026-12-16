import type { TypeMappings } from '../../src/declaration/index.js';

// The decorators io.genara.class-validator declares in its manifest; the SDK itself knows no library.
export const CLASS_VALIDATOR_TYPE_MAPPINGS: TypeMappings = {
  STRING: { 'typescript+class-validator': { annotations: ['IsString'] } },
  NUMBER: { 'typescript+class-validator': { annotations: ['IsNumber'] } },
  BOOLEAN: { 'typescript+class-validator': { annotations: ['IsBoolean'] } },
  DATE: {
    'typescript+class-validator': {
      annotations: ['IsDate'],
      externalAnnotations: [{ name: 'Type', argument: '() => Date' }],
      imports: ["import { Type } from 'class-transformer';"],
    },
  },
  INTEGER: { 'typescript+class-validator': { annotations: ['IsInt'] } },
  DOUBLE: { 'typescript+class-validator': { annotations: ['IsNumber'] } },
};
