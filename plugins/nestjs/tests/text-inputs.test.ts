import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import valibotManifestJson from '../../valibot/plugin.json';
import valibotModule from '../../valibot/src/apply';
import zodManifestJson from '../../zod/plugin.json';
import zodModule from '../../zod/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const PLUGINS = { zod: { manifest: load(zodManifestJson), module: zodModule }, valibot: { manifest: load(valibotManifestJson), module: valibotModule } };

/** The DTO file of a type `Page { limit?: INTEGER, open: BOOLEAN }` that one endpoint takes at each of `slots`. */
async function renderPage(slots: string[], style?: keyof typeof PLUGINS): Promise<string> {
  const [type] = Object.values(MINI_SPEC.dataTypes);
  const [endpoint] = Object.values(MINI_SPEC.endpoints);
  const [field] = Object.values(MINI_SPEC.fields);
  const add = (id: string, name: string, dataTypeId: string, isRequired: boolean) => ({ [id]: { ...field, id, name, parentDataTypeId: 'dt-page', dataTypeId, isRequired, isArray: false, constraints: undefined } });
  const specData = {
    ...MINI_SPEC,
    dataTypes: {
      ...MINI_SPEC.dataTypes,
      'dt-int': { ...type, id: 'dt-int', name: 'INTEGER', isPredefined: true },
      'dt-bool': { ...type, id: 'dt-bool', name: 'BOOLEAN', isPredefined: true },
      'dt-page': { ...type, id: 'dt-page', name: 'Page', isPredefined: false, ...(style ? { declarationStyle: style } : {}) },
    },
    fields: { ...MINI_SPEC.fields, ...add('f-limit', 'limit', 'dt-int', false), ...add('f-open', 'open', 'dt-bool', true) },
    endpoints: { ...MINI_SPEC.endpoints, 'e-page': { ...endpoint, id: 'e-page', name: 'page', path: '/page', ...Object.fromEntries(slots.map((slot) => [slot, 'dt-page'])) } },
  };
  const input = { plugins: [{ manifest: load(manifestJson), module }, ...(style ? [PLUGINS[style]] : [])], services: [], spec: stubSpec(), specData } as unknown as StackInput;
  const store = new MemoryStore();
  expect((await runStack(store, input)).errors).toEqual([]);
  return store.read('services/billing-api/src/dto/page.dto.ts')!;
}

describe('numbers and booleans in a query (benchmark: ?limit=3 answered "limit must be an integer number")', () => {
  it('reads them from the text before class-validator checks them', async () => {
    const dto = await renderPage(['queryParamDatatypeId']);
    expect(dto).toContain("import { Transform } from 'class-transformer';");
    expect(dto).toMatch(/@Transform\(\(\{ value \}\) => \(typeof value === 'string' && value\.trim\(\) \? Number\(value\) : value\)\)[^;]*limit\?: number;/);
    expect(dto).toMatch(/@Transform\(\(\{ value \}\) => \(value === 'true'[^;]*open: boolean;/);
  });

  it('refuses a whole number beyond what a number can hold, in a request only (benchmark: 1e19 answered 500)', async () => {
    const bounds = /@Min\(-9007199254740991\)\s+@Max\(9007199254740991\)[^;]*limit\?: number;/;
    expect(await renderPage(['queryParamDatatypeId'])).toMatch(bounds);
    expect(await renderPage(['bodyDatatypeId'])).toMatch(bounds);
    expect(await renderPage(['bodyDatatypeId'], 'zod')).not.toContain('9007199254740991');
  });

  it('reads them in a zod and in a valibot schema', async () => {
    const zod = await renderPage(['queryParamDatatypeId'], 'zod');
    expect(zod).toContain('limit: z.coerce.number().int().optional()');
    expect(zod).toContain('open: z.stringbool()');
    const valibot = await renderPage(['headerDatatypeId'], 'valibot');
    expect(valibot).toContain('v.pipe(v.pipe(v.string(), v.trim(), v.nonEmpty(), v.transform(Number), v.number()), v.integer())');
    expect(valibot).toContain("open: v.pipe(v.picklist(['true', 'false']), v.transform((value) => value === 'true'))");
  });

  it('leaves the types of a JSON body as strict as they are', async () => {
    expect(await renderPage(['bodyDatatypeId'])).not.toContain('class-transformer');
    expect(await renderPage(['bodyDatatypeId'], 'zod')).toContain('limit: z.number().int().optional()');
    expect(await renderPage(['bodyDatatypeId', 'queryParamDatatypeId'], 'zod')).toContain('open: z.boolean()');
  });
});
