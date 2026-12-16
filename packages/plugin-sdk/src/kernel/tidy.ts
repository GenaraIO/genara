/** Collapses runs of blank lines and trims trailing whitespace a render may leave behind. */
export const tidy = (source: string): string => source.replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
