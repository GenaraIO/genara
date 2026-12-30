import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { compareWithRender, countLines, formatHandEdits, groupByMethod } from '../src/hand-edits';
import { findMethod } from '../src/methods';
import { listProjectFiles } from '../src/own-files';
import { rewindRender } from '../src/pulled-render';

const SERVICE = `import { Injectable } from '@nestjs/common';

@Injectable()
export class LoansService {
  constructor(private readonly db: Db) {}

  async returnLoan(id: string): Promise<Loan> {
  }

  async listLoans(
    query: LoanFilter,
  ): Promise<Loan[]> {
    const rows = await this.db.loans.findMany();
    return rows.map(toLoan);
  }
}
`;
const FILE = 'services/library/src/loans/loans.service.ts';

describe('the method of a line', () => {
  const find = (file: string, text: string, part: string): string | undefined => {
    const lines = text.split('\n');
    return findMethod(file, lines, lines.findIndex((line) => line.includes(part)));
  };

  it('is the outermost one, also behind a signature of several lines', () => {
    expect(find('a.ts', SERVICE, 'rows.map')).toBe('listLoans');
    expect(find('a.ts', SERVICE, 'query: LoanFilter')).toBe('listLoans');
    expect(find('a.ts', SERVICE, 'async returnLoan')).toBe('returnLoan');
    expect(find('a.ts', SERVICE, 'import')).toBeUndefined();
    expect(find('a.ts', 'export const load = async () => {\n  const pick = (a) => {\n    run(a);\n  };\n};\n', 'run(a)')).toBe('load');
  });

  it('is found in Python, Go and Java, and in no other kind of file', () => {
    expect(find('a.py', 'async def return_loan(id: str):\n    if id:\n        return None\n', 'return None')).toBe('return_loan');
    expect(find('a.go', 'func (h *Handler) ReturnLoan(c *gin.Context) {\n\tif ok {\n\t\tc.Status(200)\n\t}\n}\n', 'Status')).toBe('ReturnLoan');
    expect(find('A.java', 'class A {\n  public ResponseEntity<Loan> returnLoan(String id) {\n    return ok(id);\n  }\n}\n', 'ok(id)')).toBe('returnLoan');
    expect(find('a.yaml', 'a(b):\n  c: 1\n', 'c: 1')).toBeUndefined();
  });
});

describe('genara diff', () => {
  const edited = SERVICE.replace("import { Injectable }", "import { Injectable, NotFoundException }").replace('Promise<Loan> {\n', 'Promise<Loan> {\n    if (!id) {\n      throw new NotFoundException();\n    }\n');

  it('groups the changed lines by their method', () => {
    expect(groupByMethod(FILE, SERVICE, edited)).toEqual([
      { lines: ["-import { Injectable } from '@nestjs/common';", "+import { Injectable, NotFoundException } from '@nestjs/common';"] },
      { name: 'returnLoan', lines: ['+    if (!id) {', '+      throw new NotFoundException();', '+    }'] },
    ]);
  });

  const compare = (disk: Record<string, string>, render: Record<string, string>) =>
    compareWithRender(new Map(Object.entries(render)), Object.keys(disk), (file) => disk[file] ?? null, async (_file, text) => text.replaceAll("'", '"'));

  it('shows only what is written by hand: edits, own files, files that are gone', async () => {
    const migration = 'databases/db/prisma/migrations/20261230025743_genara_db69b010/migration.sql';
    const edits = await compare({ [FILE]: edited.replaceAll("'", '"'), 'a.ts': 'x("a")', 'b.ts': 'let a=1', 'start.sh': 'echo\n', [migration]: 'x' }, { [FILE]: SERVICE, 'a.ts': "x('a')", 'b.ts': 'let a = 1', '.env-example': 'A=' });
    const rest = ['', 'files of the render that are gone', '  .env-example', '', 'your own files', '  start.sh 1 line', ''];
    // The lines are in the files, so a whole project names only the methods.
    expect(formatHandEdits(edits, true)).toEqual([FILE, '  outside of methods +1 -1', '  returnLoan +3', ...rest, 'the changed lines of one: genara diff <file or folder>', '3 files are as Genara wrote them']);
    expect(countLines(edits)).toMatchObject({ edited: [{ path: FILE, added: 4, removed: 1, methods: [{ added: 1, removed: 1 }, { name: 'returnLoan', added: 3, removed: 0 }] }], same: 3 });
    expect(formatHandEdits(edits, false)).toEqual([
      FILE,
      '  - import { Injectable } from "@nestjs/common";',
      '  + import { Injectable, NotFoundException } from "@nestjs/common";',
      '  returnLoan',
      '    + if (!id) {',
      '    +   throw new NotFoundException();',
      '    + }',
      ...rest,
      '3 files are as Genara wrote them',
    ]);
  });

  it('has one line per folder for very many methods', async () => {
    const edits = await compare({ [FILE]: edited }, { [FILE]: SERVICE });
    const files = Array.from({ length: 200 }, (_, index) => ({ ...edits.edited[0]!, path: `src/a${index}.ts` }));
    expect(formatHandEdits({ edited: files, deleted: [], own: [{ path: 'start.sh', lines: 3 }, { path: 'src/b/c.ts', lines: 1 }], same: 1 }, true)).toEqual([
      'files of the render you edited',
      '  src/: 200 files +800 -200',
      '',
      'your own files',
      '  start.sh, 3 lines',
      '  src/b/: 1 file, 1 line',
      '',
      'the changed lines of one: genara diff <file or folder>',
      '1 file is as Genara wrote it',
    ]);
  });

  it('lists the files .gitignore keeps, without a repository too', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'genara-own-files-'));
    for (const [file, text] of Object.entries({ '.gitignore': '*.db\n', 'a.db': '', 'a.ts': '', 'a.ts.rej': '', '.genara/spec.json': '{}', 'app/node_modules/x/index.js': '' })) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), text);
    }
    expect(listProjectFiles(root)).toEqual(['.gitignore', 'a.ts']);
  });

  it('finds the render of the last pull behind the changes of the model since', () => {
    const create = (file: string, content: string) => ({ op: 'create' as const, path: file, content });
    const now = { spec: {}, changeSet: { ops: [create('same.ts', 'a'), create('edited.ts', 'new'), create('added.ts', 'x'), create('to.ts', 'b'), create('.genara/spec.json', '{}')] } };
    const step = { spec: {}, previous: { 'edited.ts': 'old', 'from.ts': 'b', 'gone.ts': 'g' }, changeSet: { ops: [{ op: 'edit' as const, path: 'edited.ts', expectedSha256: '', edits: [] }, create('added.ts', 'x'), { op: 'rename' as const, from: 'from.ts', to: 'to.ts' }, { op: 'delete' as const, path: 'gone.ts', expectedSha256: '' }] } };
    expect(Object.fromEntries(rewindRender(now as never, step as never))).toEqual({ 'same.ts': 'a', 'edited.ts': 'old', 'from.ts': 'b', 'gone.ts': 'g' });
  });
});
