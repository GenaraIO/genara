import { describe, expect, it } from 'bun:test';
import { formatPaths, NAMED_FILES, SINGLE_LINES } from '../src/group-lines';

const files = (count: number): string[] => Array.from({ length: count }, (_, index) => `src/dto/f${index}.ts`);

describe('formatPaths', () => {
  it('gives a short list a line per file', () => {
    expect(formatPaths(files(SINGLE_LINES))).toEqual(files(SINGLE_LINES));
  });

  it('gives a long list a line per folder that names every file, and a lone file its path', () => {
    const names = files(SINGLE_LINES).map((file) => file.slice('src/dto/'.length));
    expect(formatPaths(['.env', ...files(SINGLE_LINES), 'src/main.ts', 'README.md'])).toEqual(['.env, README.md', `src/dto/: ${names.join(', ')}`, 'src/main.ts']);
  });

  it('counts the files of a folder with very many', () => {
    expect(formatPaths([...files(NAMED_FILES + 1), 'src/main.ts'])).toEqual([`src/dto/: ${NAMED_FILES + 1} files`, 'src/main.ts']);
  });
});
