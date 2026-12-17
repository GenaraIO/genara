/**
 * TODO: Write docsstring
 */
export function indent(code: string, indentation: string): string {
  if (!indentation) return code;

  // Split into lines and trim trailing whitespace from each line
  const lines = code.split(/\r?\n/).map((line) => line.trimEnd());
  if (lines.length === 0) return code;

  // First line: no indentation (continues inline)
  // Subsequent lines: indent with spaces matching the column position
  const indentSpaces = " ".repeat(indentation.length);
  return (
    lines[0] +
    (lines.length > 1
      ? "\n" +
        lines
          .slice(1)
          .map((line) => indentSpaces + line)
          .join("\n")
      : "")
  );
}

export function detectIndentation(code: string): string | undefined {
  // Find the last line in the code (the line where the interpolation occurs)
  const lines = code.split(/\r?\n/);
  const lastLine = lines[lines.length - 1];

  // The indentation for the interpolated value should match the column position
  // where the interpolation begins (i.e., the length of content on the last line)
  // This accounts for cases like "prefix---${value}" where we want to continue from that position
  return lastLine;
}
