import type { NameCase } from '../../core/name-case.js';
import type { ModelDeclarationSpec } from '../../core/render.js';

const enumStyle = (id: string, fieldLine: string, nameCase?: NameCase, valueCase?: NameCase): ModelDeclarationSpec => ({
  id,
  kind: 'enum',
  strategy: '',
  language: 'typescript',
  header: 'export enum {TypeName} {',
  footer: '}',
  fieldLine,
  emptyBody: '  // add values...',
  validation: 'none',
  ...(nameCase ? { nameCase } : {}),
  ...(valueCase ? { valueCase } : {}),
});

/** Shapes a TypeScript project can produce without any validator plugin. */
export const TYPESCRIPT_BUILTINS: Record<string, ModelDeclarationSpec> = {
  interface: {
    id: 'interface',
    strategy: '',
    language: 'typescript',
    header: 'export interface {TypeName} {',
    footer: '}',
    fieldLine: '  {name}{optional}: {type};',
    emptyBody: '',
    optionalMarker: '?',
    nullableTemplate: '{type} | null',
    validation: 'none',
  },
  type: {
    id: 'type',
    strategy: '',
    language: 'typescript',
    header: 'export type {TypeName} = {',
    footer: '};',
    fieldLine: '  {name}{optional}: {type};',
    emptyBody: '',
    optionalMarker: '?',
    nullableTemplate: '{type} | null',
    validation: 'none',
  },
  // A string enum: each field name is a member, its own name as the value. Field types play no
  // part here, which is why the line has no {type} — the wire value stays readable and stable.
  enum: enumStyle('enum', "  {name} = '{value}',"),
  // The same members in the other spellings TypeScript projects use; the id is what the spec stores.
  'enum-constant': enumStyle('enum-constant', "  {name} = '{value}',", 'constant'),
  'enum-constant-lower': enumStyle('enum-constant-lower', "  {name} = '{value}',", 'constant', 'snake'),
  'enum-pascal': enumStyle('enum-pascal', "  {name} = '{value}',", 'pascal', 'snake'),
  // No value: TypeScript numbers the members, so the order of the fields is the wire value.
  'enum-numeric': enumStyle('enum-numeric', '  {name},', 'constant'),
};
