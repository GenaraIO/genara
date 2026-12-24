import { HELPERS, type PluginContext } from '@genara-io/plugin-sdk';

/**
 * `README.md`, portiert aus dem eingefrorenen Template (2026-08-26) -- und dabei ABSICHTLICH
 * NICHT byte-treu.
 *
 * Der Template-Render trug zwei echte Fehler ins generierte Projekt, gemessen an MINI_SPEC
 * (269 Bytes, sha1 0acba025246f):
 *
 *   ### listInvoices
 *   GET /invoices
 *
 *   undefined,### createInvoice
 *
 * 1. `${v.description}` -- Endpunkte tragen im Spec keine Beschreibung, also stand dort wortwoertlich
 *    `undefined`.
 * 2. `${endpoints.map(...)}` interpoliert ein ARRAY; JavaScript verbindet es mit Komma, daher das
 *    `,###` mitten im Dokument.
 *   Dazu ein fuehrendes Leerzeichen in Zeile 1 (der Template-Literal begann mit `userCode(` `).
 *
 * Beides wird hier behoben statt konserviert. Der Paritaetstest vergleicht Nicht-TS-Dateien
 * byteweise, deshalb traegt er fuer diese Datei einen begruendeten ALLOWED_DIFF-Eintrag: er prueft
 * jetzt die STRUKTUR (Titel, Beschreibung, ein Abschnitt pro Endpunkt) und ausdruecklich, dass
 * weder `undefined` noch das Komma-Artefakt wieder auftauchen.
 */
export const readmeMd = (ctx: PluginContext, serviceId: string, dir: string): string => {
  const spec = ctx.specData as unknown as {
    services: Record<string, { name: string; description?: string }>;
    endpoints: Record<string, { name: string; method: string; path: string; description?: string; serviceId: string }>;
  };
  const service = spec.services[serviceId]!;
  const endpoints = Object.values(spec.endpoints ?? {})
    .filter((endpoint) => endpoint.serviceId === serviceId)
    .map((endpoint) => {
      const head = `### ${endpoint.name}\n${endpoint.method} ${endpoint.path}`;
      return endpoint.description ? `${head}\n\n${endpoint.description}` : head;
    });

  const file = HELPERS.kebab(service.name);
  return `# ${service.name}
${service.description ?? ''}

## What is there

Routes, status codes and the checks of path, query and body are generated: an invalid or unknown field answers 400.
Write the logic in \`src/${file}.service.ts\` and call it from the handlers in \`src/${file}.controller.ts\`:
\`return this.${HELPERS.camel(service.name)}.<method>(body)\`.

## Run

This folder is one service of the project. From the project root, the folder that holds \`services/\`:

\`\`\`sh
bun install --cwd ${dir}
bun run --cwd ${dir} build
bun run --cwd ${dir} start:prod   # the port comes from PORT
bun run --cwd ${dir} test         # src/**/*.test.ts, with bun:test
\`\`\`

In this folder the same without \`--cwd ${dir}\`. \`start:dev\` runs with watch.

## Endpoints

${endpoints.join('\n\n')}
`;
};
