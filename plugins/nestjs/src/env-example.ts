import { HELPERS } from '@genara-io/plugin-sdk';

export type EnvVariable = {
  name: string;
  description?: string;
  kind?: 'plaintext' | 'secret' | 'file';
  /** The value this service gets (its own, else the project default); a secret or a file has none. */
  value?: string;
};

// A value dotenv reads back as written: letters, digits and the punctuation of paths and URLs, no spaces, quotes or #.
const PLAIN_VALUE = /^[A-Za-z0-9_./:@%+,=-]*$/;

const valueOf = (variable: EnvVariable): string => {
  const value = variable.kind === 'secret' || variable.kind === 'file' ? '' : (variable.value ?? '');
  return PLAIN_VALUE.test(value) ? value : JSON.stringify(value);
};

const SECRET_NOTE = 'Secret: supplied by the deployment, not set in Genara.';
const FILE_NOTE = 'File: the deployment mounts it and sets this variable to its path.';

/** The keys the app itself reads, then those of the spec by name; a plugin with a client adds the key of its address. */
export function envExample(variables: EnvVariable[], baseKeys: string[] = ['PORT']): string {
  // Reihenfolge: erst die festen Schluessel, dann die des Specs nach Schluessel sortiert. Eine
  // Spec-Variable, die auf einen festen Schluessel faellt, behaelt dessen Platz und bringt ihre
  // Beschreibung mit -- sonst stuende der Schluessel zweimal in der Datei.
  const entries = new Map<string, { description: string | undefined; value: string }>(
    baseKeys.map((key) => [key, { description: undefined, value: '' }]),
  );

  const fromSpec = variables
    .map((variable) => ({
      key: HELPERS.constant(variable.name),
      value: valueOf(variable),
      description: [variable.description, variable.kind === 'secret' ? SECRET_NOTE : variable.kind === 'file' ? FILE_NOTE : undefined]
        .filter((line): line is string => Boolean(line))
        .flatMap((line) => line.split('\n'))
        .join('\n# '),
    }))
    .sort((left, right) => left.key.localeCompare(right.key));

  for (const { key, description, value } of fromSpec) entries.set(key, { description: description || undefined, value });

  const blocks = [...entries].map(([key, { description, value }]) =>
    description ? `# ${description}\n${key}=${value}` : `${key}=${value}`,
  );

  return `${blocks.join('\n\n')}\n`;
}
