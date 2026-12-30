import path from 'node:path';

// Which method a line of code stands in, for the languages the plugins write.

const CODE = new Set(['.ts', '.tsx', '.js', '.mjs', '.jsx', '.py', '.go', '.java']);

// Words that stand in front of a parenthesis and name no method.
const NO_METHOD = /^\s*(?:return|if|for|while|switch|catch|new|await|throw|else|do|with|yield|case|super|import|elif|except|assert)\b/;
// The head of a method: words such as `public async` or a type, then `name(`, also `func (h *Handler) Name(` and `name<T>(`; not a call with a text first, `describe('…`.
const METHOD = /^\s*(?:func\s+\([^)]*\)\s+)?(?:[\w$.<>[\],?]+\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^()]*>)?\((?!['"`])/;
// `const name = (…) =>`, `export const name = async function`: a function with a name of its own.
const NAMED_FUNCTION = /^\s*(?:export\s+)?const\s+([\w$]+)[^=]*=\s*(?:async\s*)?(?:\(|function\b)/;

const readName = (line: string): string | undefined => (NO_METHOD.test(line) ? undefined : (NAMED_FUNCTION.exec(line) ?? METHOD.exec(line))?.[1]);

const measureIndent = (line: string): number => line.length - line.trimStart().length;

// A bracket at the start closes what a line above of the same indent opened: `}`, or the end of a long signature, `): Promise<Loan> {`.
const CLOSING = /^\s*[})\]]/;

/** The outermost method around a line, found by what stands less indented above it; undefined outside of one. */
export function findMethod(file: string, lines: string[], index: number): string | undefined {
  if (!CODE.has(path.extname(file))) return undefined;
  let last = lines[index] ?? '';
  let found = readName(last);
  for (let at = index - 1; at >= 0; at -= 1) {
    const line = lines[at]!;
    const isOpener = found === undefined && CLOSING.test(last) && measureIndent(line) === measureIndent(last);
    if (line.trim() === '' || (measureIndent(line) >= measureIndent(last) && !isOpener)) continue;
    found = readName(line) ?? found;
    last = line;
  }
  return found;
}
