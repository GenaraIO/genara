// A JSON list column of strings; anything else reads as the empty list.
export const readTextList = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((entry): entry is string => typeof entry === 'string') : []);
