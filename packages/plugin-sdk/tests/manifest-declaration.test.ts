import { describe, expect, it } from 'bun:test';
import type { ConstraintMappings, DeclarationContributor, ModelDeclarationSpec } from '@genara-io/declaration';
import { parseManifestV2 } from '../src/manifest';

const PYDANTIC: ModelDeclarationSpec = {
  id: 'pydantic',
  strategy: '',
  language: 'python',
  imports: ['from pydantic import BaseModel'],
  header: 'class {TypeName}(BaseModel):',
  footer: '',
  fieldLine: '    {name}: {type}',
  emptyBody: '    pass',
  arrayTemplate: 'list[{type}]',
  optionalTemplate: '{type} | None = None',
  constraintTemplate: 'Annotated[{type}, Field({checks})]',
  validation: 'schema',
  schemaExpression: '{TypeName}',
  aliasTemplate: 'Annotated[{type}, Field(alias={alias})]',
  aliasImports: ['from typing import Annotated', 'from pydantic import Field'],
};

const ZOD_CONSTRAINTS: ConstraintMappings = {
  minLength: { 'typescript+zod': { check: '.min({value})' } },
  maxLength: { 'typescript+zod': { check: '.max({value})' } },
  pattern: { 'typescript+zod': { check: '.regex({value})' } },
  'format:email': { 'typescript+zod': { type: 'z.email()' } },
  minimum: { 'typescript+zod': { check: '.gte({value})' } },
  exclusiveMinimum: { 'typescript+zod': { check: '.gt({value})' } },
  minItems: { 'typescript+zod': { check: '.min({value})' } },
};

const ZOD: DeclarationContributor = {
  id: 'genara/zod',
  contributes: {
    typeMappings: {
      STRING: { 'typescript+zod': { type: 'z.string()' } },
      INTEGER: { 'typescript+zod': { type: 'z.number().int()' } },
    },
    constraintMappings: ZOD_CONSTRAINTS,
    modelDeclaration: {
      id: 'zod',
      strategy: 'zod',
      imports: ["import { z } from 'zod';"],
      header: 'export const {typeName}Schema = z.object({',
      footer: '});',
      fieldLine: '  {name}: {type},',
      emptyBody: '',
      arrayTemplate: 'z.array({type})',
      optionalTemplate: '{type}.optional()',
      constraintTemplate: '{type}{checks}',
      constraintSeparator: '',
    },
    declarationStyles: [{ id: 'zod' }],
  },
};

describe('manifest with a model declaration', () => {
  it('accepts a declaration alias template', () => {
    const manifest = {
      manifestVersion: 2,
      id: 'genara/example',
      version: '1.0.0',
      displayName: 'Example',
      description: 'x',
      vendor: 'x',
      category: 'validation',
      engines: { genara: '^2.3.0', spec: '^9.0.0' },
      main: 'src/apply.ts',
      appliesTo: ['service'],
      target: 'service',
      contributes: { modelDeclaration: PYDANTIC },
    };
    const parsed = parseManifestV2(manifest);
    expect(parsed.ok ? parsed.manifest.contributes.modelDeclaration?.aliasTemplate : parsed.errors).toBe(PYDANTIC.aliasTemplate);
  });

  it('accepts constraintMappings and the template keys in a manifest', () => {
    const manifest = {
      manifestVersion: 2,
      id: 'example/zod',
      version: '1.0.0',
      displayName: 'Zod',
      description: 'x',
      vendor: 'x',
      engines: { genara: '^2.0.0', spec: '^9.0.0' },
      main: 'src/apply.ts',
      appliesTo: ['service'],
      target: 'service',
      contributes: {
        constraintMappings: ZOD_CONSTRAINTS,
        modelDeclaration: ZOD.contributes!.modelDeclaration,
      },
    };
    const parsed = parseManifestV2(manifest);
    expect(parsed.ok).toBe(true);
    expect(parseManifestV2({ ...manifest, contributes: { constraintMappings: { minLength: { typescript: { nope: 1 } } } } }).ok).toBe(false);
  });
});
