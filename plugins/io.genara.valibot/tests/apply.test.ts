import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import {
  assertDeterministic,
  runStack,
  stubSpec,
  type StackInput,
} from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import { formatTypescriptRegex, TIME_PATTERN, translatePattern } from '@genara-io/plugin-sdk/declaration';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import nestManifestJson from 'io.genara.nestjs/plugin.json';
import nestModule from 'io.genara.nestjs/src/apply';
import zodManifestJson from 'io.genara.zod/plugin.json';
import zodModule from 'io.genara.zod/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

const styled = (styles: Record<string, string>): ProjectSpecification => {
  const specData = structuredClone(MINI_SPEC) as ProjectSpecification;
  for (const [id, style] of Object.entries(styles)) {
    (specData.dataTypes[id] as { declarationStyle?: string }).declarationStyle = style;
  }
  return specData;
};

const stack = (options: { withZod?: boolean; specData?: ProjectSpecification } = {}): StackInput => {
  const plugins = [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest, module },
  ];
  if (options.withZod) plugins.push({ manifest: load(zodManifestJson), module: zodModule });
  return {
    plugins,
    services: [],
    spec: stubSpec(),
    specData: options.specData ?? styled({ 'dt-customer': 'valibot' }),
  };
};

describe('genara/valibot', () => {
  it('a data type with declarationStyle valibot renders as a valibot schema', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const dto = store.read('services/billing-api/src/dto/customer.dto.ts')!;
    expect(dto).toContain("import * as v from 'valibot';");
    expect(dto).toContain('export const customerSchema = v.object({');
    expect(dto).toContain('displayName: v.string(),');
    expect(dto).toContain('export type Customer = v.InferOutput<typeof customerSchema>;');

    // The other type keeps the template default (class-validator classes).
    expect(store.read('services/billing-api/src/dto/invoice.dto.ts')).toContain('export class Invoice {');
  });

  it('adds the valibot dependency', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const pkg = JSON.parse(store.read('services/billing-api/package.json')!);
    expect(pkg.dependencies.valibot).toBe('^1.4.2');
  });

  /**
   * The reason this plugin exists (KONZEPT.md): a third strategy must coexist with the other two
   * per DATA TYPE, dispatched by DataType.declarationStyle — the category is open, not exclusive.
   */
  it('coexists with zod, dispatched per data type', async () => {
    const store = new MemoryStore();
    const result = await runStack(
      store,
      stack({ withZod: true, specData: styled({ 'dt-customer': 'valibot', 'dt-invoice': 'zod' }) }),
    );
    expect(result.errors).toEqual([]);

    expect(store.read('services/billing-api/src/dto/customer.dto.ts')).toContain('v.object({');
    expect(store.read('services/billing-api/src/dto/invoice.dto.ts')).toContain('z.object({');

    const pkg = JSON.parse(store.read('services/billing-api/package.json')!);
    expect(pkg.dependencies.valibot).toBe('^1.4.2');
    expect(pkg.dependencies.zod).toBe('^4.4.3');
  });

  // The constraints live on the field, so every style renders them from the same spec.
  it('renders field constraints in each style it is switched to, from the same spec', async () => {
    const constrained = (style?: string): ProjectSpecification => {
      const specData = style ? styled({ 'dt-customer': style }) : styled({});
      (specData.fields['f-4'] as { constraints?: object }).constraints = { minLength: 2, maxLength: 40, pattern: '^[A-Z]' };
      return specData;
    };
    const dtoFor = async (style?: string): Promise<string> => {
      const store = new MemoryStore();
      const result = await runStack(store, stack({ withZod: true, specData: constrained(style) }));
      expect(result.errors).toEqual([]);
      return store.read('services/billing-api/src/dto/customer.dto.ts')!;
    };

    expect(await dtoFor('valibot')).toContain('displayName: v.pipe(v.string(), v.minLength(2), v.maxLength(40), v.regex(/^[A-Z]/u)),');
    expect(await dtoFor('zod')).toContain('displayName: z.string().min(2).max(40).regex(/^[A-Z]/u),');
    const classValidator = await dtoFor();
    expect(classValidator).toContain('  @IsString()\n  @MinLength(2)\n  @MaxLength(40)\n  @Matches(/^[A-Z]/u)\n  displayName: string;');
    expect(classValidator).toContain("import { IsString, MinLength, MaxLength, Matches, IsBoolean } from 'class-validator';");
  });

  it('renders a format and a text check in each style, through the generator', async () => {
    const dtoFor = async (style?: string): Promise<string> => {
      const specData = style ? styled({ 'dt-customer': style }) : styled({});
      (specData.fields['f-4'] as { constraints?: object }).constraints = { format: 'ipv4', startsWith: '10.' };
      const store = new MemoryStore();
      const result = await runStack(store, stack({ withZod: true, specData }));
      expect(result.errors).toEqual([]);
      return store.read('services/billing-api/src/dto/customer.dto.ts')!;
    };

    expect(await dtoFor('valibot')).toContain("displayName: v.pipe(v.string(), v.ipv4(), v.startsWith('10.')),");
    expect(await dtoFor('zod')).toContain("displayName: z.ipv4().startsWith('10.'),");
    const classValidator = await dtoFor();
    expect(classValidator).toContain("  @IsString()\n  @IsIP('4')\n  @Matches(/^10\\./u)\n  displayName: string;");
    expect(classValidator).toContain("import { IsString, IsIP, Matches, IsBoolean } from 'class-validator';");
  });

  it('renders unique items in each style, through the generator', async () => {
    const dtoFor = async (style?: string): Promise<string> => {
      const specData = style ? styled({ 'dt-invoice': style }) : styled({});
      (specData.fields['f-3'] as { constraints?: object }).constraints = { maxItems: 5, uniqueItems: true };
      const store = new MemoryStore();
      const result = await runStack(store, stack({ withZod: true, specData }));
      expect(result.errors).toEqual([]);
      return store.read('services/billing-api/src/dto/invoice.dto.ts')!;
    };
    const unique = (selector: string) => manifest.contributes.constraintMappings?.uniqueItems?.[selector]?.check;
    const zodManifest = load(zodManifestJson);

    expect(await dtoFor('valibot')).toContain(`tags: v.optional(v.pipe(v.array(v.string()), v.maxLength(5), ${unique('typescript+valibot')})),`);
    expect(await dtoFor('zod')).toContain(
      `tags: z.array(z.string()).max(5)${zodManifest.contributes.constraintMappings?.uniqueItems?.['typescript+zod']?.check}.optional(),`,
    );
    expect(await dtoFor()).toContain('  @ArrayMaxSize(5)\n  @ArrayUnique()\n  tags?: string[];');
  });

  it('the unique-items check compares by value, as JSON Schema does', () => {
    const check = manifest.contributes.constraintMappings?.uniqueItems?.['typescript+valibot']?.check ?? '';
    // Runs the rendered text itself against a stand-in for valibot, so the test needs no valibot.
    const action = new Function('v', `return ${check}`)({
      check: (requirement: (items: unknown[]) => boolean, message: string) => ({ requirement, message }),
    }) as { requirement: (items: unknown[]) => boolean; message: string };

    expect(action.message).toBe('Items must be unique');
    expect(action.requirement(['a', 'b'])).toBe(true);
    expect(action.requirement(['a', 'a'])).toBe(false);
    expect(action.requirement([new Date(0), new Date(0)])).toBe(false);
    expect(action.requirement([{ street: 'a' }, { street: 'a' }])).toBe(false);
    expect(action.requirement([{ amount: 1n }, { amount: 2n }])).toBe(true);
  });

  it('checks a time of day with the pattern of the SDK, the one the shared corpus runs in every language', () => {
    const time = manifest.contributes.constraintMappings?.['format:time']?.['typescript+valibot'];
    expect(time?.check).toBe(`v.regex(${formatTypescriptRegex(translatePattern(TIME_PATTERN))})`);
  });

  it('the stack refuses a declarationStyle no installed plugin provides', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, { ...stack(), plugins: stack().plugins.slice(0, 1) });
    expect(result.errors.some((error) => error.includes('declaration style "valibot"'))).toBe(true);
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });
});
