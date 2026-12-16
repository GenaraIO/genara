// A member line: optional readonly, an identifier in optional quotes, an optional ?/! mark, then `:`, `=`, `(` or `,`.
const MEMBER_LINE = /^\s*(?:readonly\s+)?["']?([A-Za-z_$][\w$]*)["']?[?!]?\s*[:=(,]/;
// Everything but letters and digits, so `lastLogin`, `last_login` and `LAST_LOGIN` compare equal.
const NON_ALPHANUMERIC = /[^a-z0-9]/g;

const normalizeName = (name: string) => name.toLowerCase().replace(NON_ALPHANUMERIC, "");

const isLeadingLine = (line: string) => {
  const trimmed = line.trim();
  return (
    trimmed.startsWith("@") ||
    trimmed.startsWith("/*") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("//")
  );
};

const isContinuationLine = (line: string) => line.trim().startsWith(".");

/** The lines of generated code that declare this field: its member line, its decorators and comments, and a wrapped chain. */
export function findFieldLines(lines: string[], fieldName: string): Set<number> {
  const wanted = normalizeName(fieldName.trim());
  const found = new Set<number>();
  if (!wanted) return found;

  lines.forEach((line, index) => {
    const member = MEMBER_LINE.exec(line);
    if (!member || normalizeName(member[1]!) !== wanted) return;
    found.add(index);
    for (let above = index - 1; above >= 0 && isLeadingLine(lines[above]!); above--)
      found.add(above);
    for (let below = index + 1; below < lines.length && isContinuationLine(lines[below]!); below++)
      found.add(below);
  });
  return found;
}
