// A requirement line's distribution name, when followed by its end, whitespace, extras, a version, a marker or a URL.
const REQUIREMENT_NAME = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?=$|[\s[=<>!~;@])/;
// A run of `-`, `_` and `.`, which PEP 503 reads as one `-`.
const NAME_SEPARATORS = /[-_.]+/g;

/** The PEP 503 name of a requirement line, or undefined for a comment, an option such as `-r`, a URL or a blank line. */
const readRequirementName = (line: string): string | undefined =>
  REQUIREMENT_NAME.exec(line.trim())?.[1]!.toLowerCase().replace(NAME_SEPARATORS, '-');

/**
 * Merges requirement lines into a requirements.txt. An addition replaces the line of the same
 * distribution in place, else it is appended. Each run of requirements between comment, option
 * and blank lines is sorted; those lines stay where they are.
 */
export function mergePythonRequirements(existing: string | null, additions: readonly string[]): string {
  const lines = (existing ?? '').split('\n').map((line) => line.trimEnd());
  while (lines.length > 0 && lines.at(-1) === '') lines.pop();

  for (const addition of additions) {
    const name = readRequirementName(addition);
    if (name === undefined) throw new Error(`"${addition}" is no requirement line.`);
    const found = lines.findIndex((line) => readRequirementName(line) === name);
    if (found >= 0) lines[found] = addition;
    else lines.push(addition);
  }

  const merged: string[] = [];
  let run: string[] = [];
  for (const line of lines) {
    if (readRequirementName(line) !== undefined) {
      run.push(line);
      continue;
    }
    merged.push(...run.sort(), line);
    run = [];
  }
  merged.push(...run.sort());
  return merged.length === 0 ? '' : `${merged.join('\n')}\n`;
}
