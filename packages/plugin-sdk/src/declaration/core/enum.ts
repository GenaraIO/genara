/** A project enum as the spec holds it: a fixed list of values, each with a name people read. */
export type EnumDefinition = {
  name: string;
  description?: string | null;
  kind: 'string' | 'number';
  members: readonly EnumMemberDefinition[];
};

export type EnumMemberDefinition = { name: string; value: string | number; description?: string | null };

// A line break of any platform; a description renders on one comment line.
const LINE_BREAK = /\s*\r?\n\s*/g;

/** A description on one line, or undefined when there is nothing to say. */
export const formatEnumComment = (text: string | null | undefined): string | undefined => {
  const line = text?.replace(LINE_BREAK, ' ').trim();
  return line ? line : undefined;
};
