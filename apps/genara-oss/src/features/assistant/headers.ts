import type { HttpHeader } from "./types";

// A row with an empty half is a row still being typed, not a header to send.
export function headerRecord(headers: HttpHeader[] = []): Record<string, string> {
  return Object.fromEntries(
    headers
      .map((header) => ({ name: header.name.trim(), value: header.value.trim() }))
      .filter((header) => header.name && header.value)
      .map((header) => [header.name, header.value]),
  );
}

export function legacyHeaders(name?: string, value?: string): HttpHeader[] | undefined {
  return name && value ? [{ name, value }] : undefined;
}
