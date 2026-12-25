import { describe, expect, it } from 'bun:test';
import { definePlugin, parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import { asNestjs } from './_as-nestjs';
import module from '../src/apply';
// The manifest only: the resolver reads contributions, it never runs the plugin.
import zodManifestJson from '../../zod/plugin.json';
import classValidatorManifestJson from '../../class-validator/plugin.json';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(asNestjs(raw));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const contributesOnly = definePlugin({ async apply() {} });

type Chosen = { declarationStyle?: string; declarationStylePlugin?: string };

const stack = (chosen: Chosen, withZod = false, extra: unknown[] = []): StackInput => ({
  plugins: [
    ...(withZod ? [{ manifest: load(zodManifestJson), module: contributesOnly }] : []),
    ...extra.map((raw) => ({ manifest: load(raw), module: contributesOnly })),
    { manifest: load(manifestJson), module },
  ],
  services: [{ id: 'svc-api' }],
  spec: stubSpec(),
  specData: {
    ...MINI_SPEC,
    dataTypes: {
      ...MINI_SPEC.dataTypes,
      'dt-invoice': { ...MINI_SPEC.dataTypes['dt-invoice'], ...chosen },
    },
  } as never,
});

const run = async (chosen: Chosen, withZod = false, extra: unknown[] = []) => {
  const store = new MemoryStore();
  const result = await runStack(store, stack(chosen, withZod, extra));
  return { errors: result.errors, dto: store.read('services/billing-api/src/dto/invoice.dto.ts') };
};

describe('declaration styles', () => {
  it('renders a built-in style from the template instead of demanding a plugin', async () => {
    const { errors, dto } = await run({ declarationStyle: 'interface' });

    expect(errors).toEqual([]);
    expect(dto).toContain('interface Invoice');
  });

  it('renders the other built-in style', async () => {
    const { errors, dto } = await run({ declarationStyle: 'type' });

    expect(errors).toEqual([]);
    expect(dto).toContain('type Invoice');
  });

  it('renders its default for another language\'s built-in shape, such as Go\'s struct, instead of failing the export', async () => {
    const plain = await run({});
    for (const style of ['struct', 'dataclass']) {
      const { errors, dto } = await run({ declarationStyle: style });
      expect(errors).toEqual([]);
      expect(dto).toBe(plain.dto);
    }
  });

  it('renders class-validator, its default, without the plugin of that name (benchmark)', async () => {
    const { errors, dto } = await run({ declarationStyle: 'class-validator' });
    expect(errors).toEqual([]);
    expect(dto).toBe((await run({})).dto);
  });

  it('renders class-validator without its plugin next to zod, and leaves zod as it is', async () => {
    const { errors, dto } = await run({ declarationStyle: 'class-validator' }, true);
    expect(errors).toEqual([]);
    expect(dto).toBe((await run({})).dto);
    expect((await run({ declarationStyle: 'zod' }, true)).dto).toContain('z.object(');
  });

  it('renders a plugin style the data type names', async () => {
    const { errors, dto } = await run(
      { declarationStyle: 'zod', declarationStylePlugin: 'genara/zod' },
      true,
    );

    expect(errors).toEqual([]);
    expect(dto).toContain('z.object(');
  });

  it('still resolves an unqualified style by search, for rows written before qualification', async () => {
    const { errors, dto } = await run({ declarationStyle: 'zod' }, true);

    expect(errors).toEqual([]);
    expect(dto).toContain('z.object(');
  });

  it('names the plugin that is missing rather than the style alone', async () => {
    const { errors } = await run({
      declarationStyle: 'zod',
      declarationStylePlugin: 'genara/zod',
    });

    expect(errors.join('\n')).toContain('which is not installed');
  });

  it('names the data type and the styles it could take when no plugin provides the style (benchmark: "class" with class-validator)', async () => {
    const { errors } = await run({ declarationStyle: 'class' }, false, [classValidatorManifestJson]);

    expect(errors.join('\n')).toContain(
      'data type Invoice: no installed plugin provides declaration style "class"; available declaration styles: interface, type, class-validator (genara/class-validator)',
    );
  });

  it('refuses a built-in id the template cannot render', async () => {
    const { errors } = await run({ declarationStyle: 'record' });

    expect(errors.join('\n')).toContain('no installed plugin provides declaration style "record"');
  });

  it('renders enum, which the SDK now carries as a built-in shape', async () => {
    const { errors, dto } = await run({ declarationStyle: 'enum' });

    expect(errors).toEqual([]);
    expect(dto).toContain('export enum');
  });
});

describe('may be null and a date without a time (spec 9.27.0)', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const extra = (style: Chosen) =>
    ({
      ...MINI_SPEC,
      dataTypes: {
        ...MINI_SPEC.dataTypes,
        'dt-invoice': { ...MINI_SPEC.dataTypes['dt-invoice'], ...style },
        'dt-date': { createdAt: at, updatedAt: at, id: 'dt-date', name: 'DATE', isPredefined: true },
      },
      fields: {
        ...MINI_SPEC.fields,
        'f-30': { createdAt: at, updatedAt: at, id: 'f-30', name: 'due', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-date', isRequired: true, isNullable: true, constraints: { format: 'date' } },
        'f-31': { createdAt: at, updatedAt: at, id: 'f-31', name: 'memo', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-string', isRequired: false, isNullable: true },
      },
    }) as never;
  const render = async (style: Chosen, withZod = false) => {
    const store = new MemoryStore();
    const result = await runStack(store, { ...stack(style, withZod), specData: extra(style) });
    return { errors: result.errors, dto: store.read('services/billing-api/src/dto/invoice.dto.ts') ?? '' };
  };

  it('guards a required nullable field with ValidateIf and checks the bare date as an ISO date string', async () => {
    const { errors, dto } = await render({});
    expect(errors).toEqual([]);
    expect(dto).toContain("import { IsString, IsNumber, IsArray, ValidateIf, Matches, IsOptional } from 'class-validator';");
    expect(dto).toContain(
      '  @IsString()\n  @ValidateIf((_object, value) => value !== null)\n  @Matches(/^([0-9]{4}-(02-(0[1-9]|1[0-9]|2[0-8])|(0[469]|11)-(0[1-9]|[12][0-9]|30)|(0[13578]|1[02])-(0[1-9]|[12][0-9]|3[01]))|([0-9]{2}(0[48]|[2468][048]|[13579][26])|([02468][048]|[13579][26])00)-02-29)$/u)\n  due: string | null;',
    );
    expect(dto).toContain('  @IsString()\n  @IsOptional()\n  memo?: string | null;');
  });

  it('writes nullable and nullish in zod, and the bare date as z.iso.date()', async () => {
    const { errors, dto } = await render({ declarationStyle: 'zod', declarationStylePlugin: 'genara/zod' }, true);
    expect(errors).toEqual([]);
    expect(dto).toContain('  due: z.iso.date().nullable(),\n  memo: z.string().nullish(),');
  });
});
