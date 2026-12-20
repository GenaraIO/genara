// Text for people breaks at the width of their terminal: help, the overview, errors and hints. Lines that fit stay as
// they are, so text that is already broken (commander's own help) passes unchanged. Piped output keeps long lines.

/** The width to break at: the terminal's columns, or none when the stream is no terminal. */
export const terminalWidth = (stream: { isTTY?: boolean; columns?: number } = process.stdout): number | undefined =>
  stream.isTTY === true && stream.columns && stream.columns > 20 ? stream.columns : undefined;

// Where a broken line goes on: below the second column of a two-column line (`  --json   print ...`), below the text
// of a list item (`  - item`) or of a label (`hint: ...`), else at the line's own indent.
// A column that leaves less than MIN_TEXT characters for the text is not worth keeping.
const MIN_TEXT = 24;
function continuationIndent(line: string, width: number): number {
  const indent = line.match(/^\s*/)![0].length;
  const column = line.match(/^(\s*\S+(?: \S+)*?\s{2,})\S/)?.[1]?.length;
  if (column !== undefined && column <= width - MIN_TEXT) return column;
  const item = line.match(/^(\s*(?:[-*]|\d+\.|[\w@/.-]+:)\s+)\S/)?.[1]?.length;
  return item !== undefined && item <= width - MIN_TEXT ? item : indent;
}

/** Breaks one line at spaces so no piece is wider than width; a word longer than the line stays whole. */
function wrapLine(line: string, width: number): string[] {
  if (line.length <= width) return [line];
  const hang = ' '.repeat(continuationIndent(line, width));
  const lead = line.match(/^\s*/)![0];
  // The spaces between words stay as written (the gap before a second column), except where the line breaks.
  const tokens = line.slice(lead.length).match(/\s+|\S+/g) ?? [];
  const lines: string[] = [];
  let current = lead;
  let gap = '';
  for (const token of tokens) {
    if (/^\s/.test(token)) {
      gap = token;
      continue;
    }
    if (current.trim() !== '' && current.length + gap.length + token.length > width) {
      lines.push(current);
      current = hang + token;
    } else current += gap + token;
    gap = '';
  }
  lines.push(current);
  return lines;
}

/** Breaks every line of text that is wider than width; without a width the text stays as it is. */
export function wrapText(text: string, width: number | undefined = terminalWidth()): string {
  if (!width) return text;
  return text
    .split('\n')
    .flatMap((line) => wrapLine(line.trimEnd(), width))
    .join('\n');
}
