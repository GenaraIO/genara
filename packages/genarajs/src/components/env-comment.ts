export function toEnvComment(input: string): string {
  return input
    .replace(/\r\n?/g, "\n")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .split("\n")
    .map((line) => `# ${line}`)
    .join("\n");
}
