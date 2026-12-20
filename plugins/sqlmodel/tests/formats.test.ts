import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginContext } from '@genara-io/plugin-sdk';
import { previewDeclaration, type PreviewField } from '@genara-io/plugin-sdk/declaration';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { manifestSource } from '../src/manifest';
import { RECOGNIZES } from '../src/recognizes';
import { SELECTOR } from '../src/types';

const parsed = parseManifestV2(manifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const manifest = parsed.manifest;

const preview = (fields: PreviewField[]) =>
  previewDeclaration({
    ref: { kind: 'plugin', pluginId: manifest.id, style: 'sqlmodel' },
    contributors: [manifest],
    name: 'Order',
    fields,
    language: 'python',
  });

/** Only what apply() reads: one service, its fields, the workspace file and the stack. */
const buildContext = (fields: Record<string, { constraints?: object }>, files: Record<string, string> = {}) => {
  const store = new Map(Object.entries(files));
  const ctx = {
    serviceId: 'svc-orders',
    specData: { services: { 'svc-orders': { name: 'orders-service' } }, fields },
    plugins: new Map(),
    workspace: {
      read: async (path: string) => store.get(path) ?? null,
      write: async (path: string, content: string) => void store.set(path, content),
    },
  } as unknown as PluginContext;
  return { ctx, store };
};

const REQUIREMENTS = 'services/orders-service/requirements.txt';

describe('io.genara.sqlmodel formats', () => {
  // Formats are constraints, not types: what the generator writes for `format:x` reads back as format x.
  it('reads back every format type the constraint table writes', () => {
    const written = Object.entries(manifestSource.contributes.constraintMappings).map(
      ([key, mapping]) => `${mapping[SELECTOR].type} ${key.slice('format:'.length)}`,
    );
    // `date` comes from the Python profile's own table and reads as DATE, a date without a time.
    const { date, ...own } = RECOGNIZES.formats;
    expect([date, RECOGNIZES.alsoReads.date]).toEqual(['date', 'DATE']);
    const read = Object.entries(own).map(([native, format]) => `${native} ${format}`);
    expect(read.sort()).toEqual(written.sort());
    for (const native of Object.keys(own)) expect(RECOGNIZES.alsoReads[native]).toBe('STRING');
  });

  it('writes a uuid, email or url field as its pydantic type, imports included', () => {
    const code = preview([
      { name: 'id', type: 'STRING', isArray: false, isRequired: true, constraints: { format: 'uuid' } },
      { name: 'contact', type: 'STRING', isArray: false, isRequired: false, constraints: { format: 'email' } },
      { name: 'links', type: 'STRING', isArray: true, isRequired: true, constraints: { format: 'url' } },
    ])!;
    expect(code).toContain('class Order(SQLModel):');
    expect(code).toContain('    id: UUID');
    expect(code).toContain('    contact: EmailStr | None = None');
    expect(code).toContain('    links: list[AnyUrl]');
  });

  it('adds email-validator once a field is constrained to the email format, never twice', async () => {
    const { ctx, store } = buildContext({ 'f-1': { constraints: { format: 'email' } } });
    await module.apply(ctx);
    await module.apply(ctx);
    expect(store.get(REQUIREMENTS)).toBe('email-validator>=2,<3\npydantic>=2.11,<3\nsqlmodel>=0.0.22,<1\n');
  });

  it('adds only sqlmodel without an email field, and nothing when both are there', async () => {
    const { ctx, store } = buildContext({ 'f-1': { constraints: { format: 'uuid' } }, 'f-2': {} });
    await module.apply(ctx);
    expect(store.get(REQUIREMENTS)).toBe('pydantic>=2.11,<3\nsqlmodel>=0.0.22,<1\n');

    const existing = 'email-validator==2.2.0\npydantic==2.12.0\nsqlmodel==0.0.24\n';
    const full = buildContext({ 'f-1': { constraints: { format: 'email' } } }, { [REQUIREMENTS]: existing });
    await module.apply(full.ctx);
    expect(full.store.get(REQUIREMENTS)).toBe(existing);
  });

  it('aliases a renamed field and keeps may be absent and may be null apart', () => {
    const code = preview([
      { name: 'class', type: 'STRING', isArray: false, isRequired: true, isNullable: true },
      { name: 'due', type: 'DATE', isArray: false, isRequired: false, isNullable: true, constraints: { format: 'date' } },
    ])!;
    expect(code).toBe(
      [
        'class Order(SQLModel):',
        '    model_config = ConfigDict(validate_by_name=True, serialize_by_alias=True)',
        '    class_: Annotated[str | None, Field(alias="class")]',
        '    due: date | None = None',
      ].join('\n'),
    );
  });

  it('stops on an unknown service id', async () => {
    const { ctx } = buildContext({});
    (ctx as { serviceId: string }).serviceId = 'svc-gone';
    await expect(module.apply(ctx)).rejects.toThrow('unknown service id svc-gone');
  });
});
