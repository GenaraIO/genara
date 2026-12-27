import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NO_DOCUMENT, renderMain } from '../src/files';
import { runRuff } from './python';

const root = mkdtempSync(join(tmpdir(), 'fastapi-main-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('app/main.py', () => {
  it('keeps a plain title and description on one line, as before', () => {
    expect(renderMain('billing-api', 'Bills.')).toContain(`from app.routes import router\n\n${NO_DOCUMENT}\n\napp = FastAPI(title="billing-api", description="Bills.", openapi_url=OPENAPI_URL)\n`);
    expect(renderMain('billing-api', undefined, true)).toContain('app = FastAPI(title="billing-api", description="", openapi_url=OPENAPI_URL, lifespan=lifespan)\n');
  });

  it('writes quotes, line breaks and a long description so ruff format keeps them', () => {
    const description = `Says "hello" to every "user".\nSecond line with a backslash \\ and ${'many words '.repeat(12)}`;
    const main = renderMain('billing-api', description, true);
    expect(main).toContain(`app = FastAPI(\n    title="billing-api",\n    description='Says "hello" to every "user".\\nSecond line with a backslash \\\\ and `);
    expect(main).toContain('    openapi_url=OPENAPI_URL,\n    lifespan=lifespan,\n)\n');
    const path = join(root, 'main.py');
    writeFileSync(path, main);
    expect(runRuff(path)).toBe('clean');
  });
});
