import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectSpecification } from '@genara-io/model';
import { renderFiles, RICH_SPEC } from './fixtures';
import { findPython, runRuff } from './python';

const at = '2026-01-01T00:00:00.000Z';
const field = (id: string, name: string, dataTypeId: string, extra: Record<string, unknown>) => ({
  [id]: { createdAt: at, updatedAt: at, id, name, parentDataTypeId: 'dt-line', dataTypeId, ...extra },
});

// RICH_SPEC's invoice line plus a required nullable date without a time, a keyword, an optional nullable and a field named `date`.
const rich = RICH_SPEC as unknown as { dataTypes: Record<string, object>; fields: Record<string, object> };
const SPEC = {
  ...rich,
  dataTypes: { ...rich.dataTypes, 'dt-date': { createdAt: at, updatedAt: at, id: 'dt-date', name: 'DATE', isPredefined: true } },
  fields: {
    ...rich.fields,
    ...field('f-40', 'due', 'dt-date', { isRequired: true, isNullable: true, constraints: { format: 'date' } }),
    ...field('f-41', 'class', 'dt-string', { isRequired: true }),
    ...field('f-42', 'memo', 'dt-string', { isRequired: false, isNullable: true }),
    ...field('f-43', 'date', 'dt-date', { isRequired: false }),
  },
} as unknown as ProjectSpecification;

const files = await renderFiles(SPEC);
const schemas = files.find((file) => file.path === 'services/billing-api/app/schemas.py')!.text;
const root = mkdtempSync(join(tmpdir(), 'fastapi-gaps-'));
mkdirSync(join(root, 'app'));
writeFileSync(join(root, 'app/__init__.py'), '');
writeFileSync(join(root, 'app/schemas.py'), schemas);
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('nullable, date-only and renamed fields in app/schemas.py', () => {
  it('writes them apart and keeps the spec names on the wire', () => {
    expect(schemas).toContain(
      [
        '    due: date | None',
        '    class_: Annotated[str, Field(alias="class")]',
        '    memo: str | None = None',
        '    date_: Annotated[datetime | None, Field(alias="date")] = None',
      ].join('\n'),
    );
  });

  it('runs under python3: null passes, absent fails, a time of day fails, the dump uses the spec names', () => {
    const python = findPython(['pydantic'], ['pydantic']);
    const code = [
      'from pydantic import ValidationError',
      'from app.schemas import InvoiceLine',
      'base = {"text": "t", "note": "n", "class": "c"}',
      'line = InvoiceLine.model_validate({**base, "due": None})',
      'print(line.due, line.class_, line.model_dump_json())',
      'print(InvoiceLine.model_validate({**base, "due": "2026-02-03"}).due)',
      'for bad in ({**base}, {**base, "due": "2026-02-03T10:00:00Z"}):',
      '    try:',
      '        InvoiceLine.model_validate(bad)',
      '        print("accepted")',
      '    except ValidationError as error:',
      '        print(error.errors()[0]["type"])',
      'print(InvoiceLine(text="t", note="n", class_="k", due=None).class_)',
    ].join('\n');
    const result = Bun.spawnSync([...python, '-W', 'error', '-c', code], { cwd: root });
    expect({ code: result.exitCode, err: result.stderr.toString() }).toEqual({ code: 0, err: '' });
    expect(result.stdout.toString().trim().split('\n')).toEqual([
      'None c {"text":"t","str":null,"list":null,"note":"n","due":null,"class":"c","memo":null,"date":null}',
      '2026-02-03',
      'missing',
      'date_from_datetime_inexact',
      'k',
    ]);
  });

  it('passes ruff check and ruff format --check', () => {
    expect(runRuff(join(root, 'app/schemas.py'))).toBe('clean');
  });
});

const pickFastapi = (): string[] | undefined => {
  try {
    return findPython(['fastapi', 'httpx'], ['fastapi', 'httpx']);
  } catch {
    return undefined;
  }
};
const fastapi = pickFastapi();

describe.skipIf(fastapi === undefined)('the OpenAPI document FastAPI builds from it', () => {
  it('says required and nullable apart, format date for the bare date, and the spec names', () => {
    const code = [
      'import json',
      'from fastapi import FastAPI',
      'from app.schemas import InvoiceLine',
      'app = FastAPI()',
      '@app.post("/echo")',
      'async def echo(line: InvoiceLine) -> InvoiceLine:',
      '    return line',
      'document = app.openapi()',
      'schemas = document["components"]["schemas"]',
      'schema = schemas.get("InvoiceLine-Input", schemas.get("InvoiceLine"))',
      'print(document["openapi"])',
      'print(sorted(schema["required"]))',
      'print(json.dumps(schema["properties"]["due"], sort_keys=True))',
      'print(json.dumps(schema["properties"]["memo"]["anyOf"], sort_keys=True))',
    ].join('\n');
    const result = Bun.spawnSync([...fastapi!, '-c', code], { cwd: root });
    expect(result.stdout.toString().trim().split('\n')).toEqual([
      '3.1.0',
      "['class', 'due', 'note', 'text']",
      '{"anyOf": [{"format": "date", "type": "string"}, {"type": "null"}], "title": "Due"}',
      '[{"type": "string"}, {"type": "null"}]',
    ]);
  });
});
