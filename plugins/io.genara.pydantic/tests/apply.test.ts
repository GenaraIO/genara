import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import {
  declarationImports,
  declarationVocabulary,
  LANGUAGE_PROFILES,
  previewDeclaration,
  resolveDeclaration,
  resolveType,
  type DeclarationContributor,
  type PreviewField,
} from '@genara-io/plugin-sdk/declaration';
import {
  assertDeterministic,
  runStack,
  stubSpec,
  type StackInput,
} from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);
const contributors: DeclarationContributor[] = [manifest];

const preview = (fields: Parameters<typeof previewDeclaration>[0]['fields'], name = 'Invoice') =>
  previewDeclaration({
    ref: { kind: 'plugin', pluginId: manifest.id, style: 'pydantic' },
    contributors,
    name,
    fields,
    language: 'python',
  });

const STYLE_REF = { kind: 'plugin', pluginId: manifest.id, style: 'pydantic' } as const;

/**
 * renderDeclaration returns head, body and foot only — the import lines are a separate call, the
 * one a framework plugin makes when it assembles the file. The preview deliberately shows neither.
 */
const importsFor = (fields: readonly PreviewField[]): string[] => {
  const { spec, profile } = resolveDeclaration(STYLE_REF, contributors, 'python')!;
  const vocabulary = declarationVocabulary(profile, contributors);
  const target = profile.target(spec.strategy);
  const declared = fields.map((field) => ({
    name: field.name,
    isArray: field.isArray,
    isRequired: field.isRequired,
    resolved: resolveType(vocabulary, field.type, target),
  }));
  return declarationImports(spec, declared, profile);
};

const stack = (): StackInput => ({
  plugins: [{ manifest, module }],
  services: [{ id: 'svc-api' }],
  spec: stubSpec(),
  specData: MINI_SPEC,
});

describe('genara/pydantic', () => {
  it('renders a data type as a BaseModel', () => {
    const code = preview([
      { name: 'invoiceNumber', type: 'STRING', isArray: false, isRequired: true },
      { name: 'amount', type: 'NUMBER', isArray: false, isRequired: true },
    ]);

    expect(code).toContain('class Invoice(BaseModel):');
    expect(code).toContain('    invoiceNumber: str');
    expect(code).toContain('    amount: float');
  });

  it('writes an array field as list[T] and an optional one with a None default', () => {
    const code = preview([
      { name: 'tags', type: 'STRING', isArray: true, isRequired: false },
    ])!;

    expect(code).toContain('    tags: list[str] | None = None');
  });

  it('pulls the import a type needs, and only when the type is used', () => {
    const date: PreviewField = { name: 'dueAt', type: 'DATE', isArray: false, isRequired: true };
    const number: PreviewField = { name: 'amount', type: 'NUMBER', isArray: false, isRequired: true };

    expect(preview([date])).toContain('    dueAt: datetime');

    expect(importsFor([date])).toEqual([
      'from pydantic import BaseModel',
      'from datetime import datetime',
    ]);
    // A file that uses no temporal type must not import datetime; ruff would flag it.
    expect(importsFor([number])).toEqual(['from pydantic import BaseModel']);
  });

  it('a type without fields still parses as Python', () => {
    expect(preview([])).toContain('    pass');
  });

  /**
   * The reason this plugin exists: a language the SDK already profiles must be reachable from a
   * manifest alone. Nothing in core/ or in languages/python knows this plugin.
   */
  it('renders against the Python profile, not the host default', () => {
    expect(LANGUAGE_PROFILES.python).toBeDefined();

    const field = [{ name: 'active', type: 'BOOLEAN', isArray: false, isRequired: true }];
    expect(preview(field)).toContain('    active: bool');

    // The declaration names its own language, so the caller's does not override it: asking for
    // typescript still renders Python. Without that, a Python style would silently resolve against
    // the host default and produce `active: boolean`.
    const askedForTypescript = previewDeclaration({
      ref: { kind: 'plugin', pluginId: manifest.id, style: 'pydantic' },
      contributors,
      name: 'Customer',
      fields: field,
      language: 'typescript',
    })!;
    expect(askedForTypescript).toContain('class Customer(BaseModel):');
    expect(askedForTypescript).toContain('    active: bool');
    expect(askedForTypescript).not.toContain('boolean');
  });

  it('adds the pydantic requirement', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    expect(store.read('services/billing-api/requirements.txt')).toBe('pydantic>=2.11,<3\n');
  });

  it('does not add the requirement twice', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    await runStack(store, stack());

    expect(store.read('services/billing-api/requirements.txt')).toBe('pydantic>=2.11,<3\n');
  });

  it('adds email-validator once a field is constrained to the email format', async () => {
    const specData = structuredClone(MINI_SPEC) as typeof MINI_SPEC;
    (specData.fields['f-4'] as { constraints?: object }).constraints = { format: 'email' };
    const store = new MemoryStore();
    await runStack(store, { ...stack(), specData });
    await runStack(store, { ...stack(), specData });

    expect(store.read('services/billing-api/requirements.txt')).toBe('email-validator>=2,<3\npydantic>=2.11,<3\n');
  });

  it('renders constraints as Annotated Field keywords, a format as its pydantic type', () => {
    const code = preview([
      { name: 'code', type: 'STRING', isArray: false, isRequired: true, constraints: { minLength: 2, pattern: '^[A-Z]+$' } },
      { name: 'mail', type: 'STRING', isArray: false, isRequired: false, constraints: { format: 'email' } },
      { name: 'tags', type: 'STRING', isArray: true, isRequired: true, constraints: { maxLength: 8, minItems: 1 } },
    ])!;
    expect(code).toContain('    code: Annotated[str, Field(min_length=2, pattern="^[A-Z]+$")]');
    expect(code).toContain('    mail: EmailStr | None = None');
    expect(code).toContain('    tags: Annotated[list[Annotated[str, Field(max_length=8)]], Field(min_length=1)]');
  });

  it('keeps "may be absent" and "may be null" apart, and a date without a time as date', () => {
    const code = preview([
      { name: 'note', type: 'STRING', isArray: false, isRequired: true, isNullable: true },
      { name: 'memo', type: 'STRING', isArray: false, isRequired: false, isNullable: true },
      { name: 'due', type: 'DATE', isArray: false, isRequired: true, constraints: { format: 'date' } },
    ])!;
    expect(code).toBe(['class Invoice(BaseModel):', '    note: str | None', '    memo: str | None = None', '    due: date'].join('\n'));
  });

  it('aliases a renamed field back to its spec name and lets the model take either', () => {
    const code = preview([
      { name: 'class', type: 'STRING', isArray: false, isRequired: true },
      { name: 'date', type: 'DATE', isArray: false, isRequired: false },
    ])!;
    expect(code).toBe(
      [
        'class Invoice(BaseModel):',
        '    model_config = ConfigDict(validate_by_name=True, serialize_by_alias=True)',
        '    class_: Annotated[str, Field(alias="class")]',
        '    date_: Annotated[datetime | None, Field(alias="date")] = None',
      ].join('\n'),
    );
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });
});
