import { describe, expect, it } from 'bun:test';
import { declarationImports, PYTHON, PYTHON_BUILTINS, renderDeclaration } from '@genara-io/plugin-sdk/declaration';

// Every enum spelling the editor offers must load in the Python a FastAPI service runs; plugin-werkzeuge.sh installs python3 in CI.
const MEMBERS = ['successful', 'last login', "it's", 'class', '2fa'].map((name) => ({
  name,
  isArray: false,
  isRequired: true,
  resolved: { type: 'str', imports: [], annotations: [] },
}));

const ENUM_STYLES = Object.values(PYTHON_BUILTINS).filter((spec) => spec.kind === 'enum');

describe('enum spellings, run by python3', () => {
  it.each(ENUM_STYLES.map((spec) => [spec.id, spec] as const))('%s loads and keeps every member', (_id, spec) => {
    if (Bun.which('python3') === null) throw new Error('python3 is not on PATH');
    const module = [
      ...declarationImports(spec, MEMBERS, PYTHON),
      renderDeclaration(spec, MEMBERS, PYTHON).replace('{TypeName}', 'Status'),
      'print(len(Status))',
    ].join('\n');
    const result = Bun.spawnSync(['python3', '-c', module]);
    expect(result.stderr.toString()).toBe('');
    expect(result.stdout.toString().trim()).toBe(String(MEMBERS.length));
  });
});

describe('an enum data type in a FastAPI service', () => {
  it('renders in the spelling the data type picked', async () => {
    const { renderFiles, RICH_SPEC } = await import('./fixtures');
    const spec = structuredClone(RICH_SPEC) as unknown as Record<string, Record<string, unknown>>;
    const at = '2026-01-01T00:00:00.000Z';
    spec.dataTypes!['dt-status'] = { createdAt: at, updatedAt: at, id: 'dt-status', name: 'InvoiceStatus', isPredefined: false, declarationStyle: 'enum-pascal' };
    spec.fields!['f-s1'] = { createdAt: at, updatedAt: at, id: 'f-s1', name: 'last login', parentDataTypeId: 'dt-status', dataTypeId: 'dt-string', isRequired: true };
    spec.fields!['f-s2'] = { createdAt: at, updatedAt: at, id: 'f-s2', name: 'status', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-status', isRequired: true };

    const files = await renderFiles(spec as never);
    const schemas = files.find((file) => file.path === 'services/billing-api/app/schemas.py')?.text ?? '';
    expect(schemas).toContain("class InvoiceStatus(Enum):\n    LastLogin = 'last_login'");
    expect(schemas).toContain('from enum import Enum');
  });
});
