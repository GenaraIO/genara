import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderFiles, RICH_SPEC } from './fixtures';
import { findPython, runRuff } from './python';

const files = await renderFiles(RICH_SPEC);
const root = mkdtempSync(join(tmpdir(), 'fastapi-schemas-'));
mkdirSync(join(root, 'app'));
writeFileSync(join(root, 'app/__init__.py'), '');
writeFileSync(join(root, 'app/schemas.py'), files.find((file) => file.path === 'services/billing-api/app/schemas.py')!.text);
afterAll(() => rmSync(root, { recursive: true, force: true }));

const run = (python: string[], code: string) => {
  const result = Bun.spawnSync([...python, '-W', 'error', '-c', code], { cwd: root });
  return { code: result.exitCode, out: result.stdout.toString().trim(), err: result.stderr.toString() };
};

// A field named `str` or `list` is renamed with its JSON key as the alias; `note: str` after it still means the builtin.
describe('app/schemas.py with fields named like builtin types, run by python3', () => {
  it('validates and serialises by the spec names without a warning', () => {
    const python = findPython(['pydantic'], ['pydantic']);
    const code = [
      'from app.schemas import InvoiceLine',
      'line = InvoiceLine.model_validate({"text": "t", "str": "s", "list": [1, 2], "note": "n"})',
      'print(line.str_, line.list_, line.note, InvoiceLine.model_fields["note"].annotation.__name__)',
      'print(line.model_dump_json(by_alias=True))',
      'print(sorted(InvoiceLine.model_json_schema(by_alias=True)["properties"]))',
    ].join('\n');
    expect(run(python, code)).toMatchObject({
      code: 0,
      out: 's [1, 2] n str\n{"text":"t","str":"s","list":[1,2],"note":"n"}\n[\'list\', \'note\', \'str\', \'text\']',
      err: '',
    });
  });

  it('passes ruff check and ruff format --check', () => {
    expect(runRuff(join(root, 'app/schemas.py'))).toBe('clean');
  });
});

// FastAPI itself is not in the CI image (python3 with pydantic only); uv brings it on a developer machine.
const pickFastapi = (): string[] | undefined => {
  try {
    return findPython(['fastapi', 'httpx'], ['fastapi', 'httpx']);
  } catch {
    return undefined;
  }
};
const fastapi = pickFastapi();

describe.skipIf(fastapi === undefined)('app/schemas.py through FastAPI', () => {
  it('reads a request and answers a response by the spec names', () => {
    const code = [
      'from fastapi import FastAPI',
      'from fastapi.testclient import TestClient',
      'from app.schemas import InvoiceLine',
      'app = FastAPI()',
      '@app.post("/echo")',
      'async def echo(line: InvoiceLine) -> InvoiceLine:',
      '    return line',
      'client = TestClient(app)',
      'print(client.post("/echo", json={"text": "t", "str": "s", "list": [1], "note": "n"}).json())',
      'print(client.post("/echo", json={"text": "t", "note": "n"}).json())',
      'print(sorted(client.get("/openapi.json").json()["components"]["schemas"]["InvoiceLine"]["properties"]))',
    ].join('\n');
    // -W error is left out here: the test client's own dependencies may warn about each other.
    const result = Bun.spawnSync([...fastapi!, '-c', code], { cwd: root });
    expect(result.stdout.toString().trim()).toBe(
      "{'text': 't', 'str': 's', 'list': [1], 'note': 'n'}\n{'text': 't', 'str': None, 'list': None, 'note': 'n'}\n['list', 'note', 'str', 'text']",
    );
  });
});
