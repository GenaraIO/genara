import { type AppUnit, HELPERS, type PluginContext, type ResolvedDataType } from '@genara-io/plugin-sdk';
import { type AccessPlan, describeTokens } from './access-control.js';
import { describeClients, type ServiceClient } from './service-clients.js';

type Spec = PluginContext['specData'];

/** The predefined types as TypeScript has them. */
export const TYPES: Record<string, string> = { STRING: 'string', NUMBER: 'number', DOUBLE: 'number', INTEGER: 'number', BOOLEAN: 'boolean', DATE: 'Date', UNKNOWN: 'unknown' };

export const typeName = (type: ResolvedDataType): string => (type.isPredefined ? (TYPES[type.name.toUpperCase()] ?? 'unknown') : HELPERS.pascal(type.name));

const describeWorkload = (spec: Spec, unit: AppUnit): string => `
It is one program with these services, each in the folder of its name below \`src/\`, and its routes start with that name:

${unit.serviceIds.map((id) => spec.services[id]!).sort((left, right) => left.name.localeCompare(right.name)).map((service) => `- ${service.name}${service.description ? `: ${service.description}` : ''}`).join('\n')}
`;

// A space or a character the shell gives a meaning: the folder of such a name needs quotes.
const NEEDS_QUOTES = /[^A-Za-z0-9_./-]/;
const quotePath = (path: string): string => (NEEDS_QUOTES.test(path) ? `'${path.replaceAll("'", "'\\''")}'` : path);

/** `README.md`: what the app is, how to run it and what its environment has to hold. The code says the rest. */
export const readmeMd = (ctx: PluginContext, unit: AppUnit, { access, clients }: { access?: AccessPlan; clients: ServiceClient[] }): string => {
  const spec = ctx.specData;
  const service = spec.services[unit.serviceIds[0]!]!;
  return `# ${unit.grouped ? unit.name : service.name}
${unit.grouped ? describeWorkload(spec, unit) : service.description ? `\n${service.description}\n` : ''}
## Run

\`\`\`sh
cd ${quotePath(unit.dir)}
bun install
bun run build
bun run start:prod
bun run test
\`\`\`

\`.env-example\` names the variables. The app listens on \`PORT\`, ${unit.grouped ? '3000 without it, and on `HOST`, this machine only without it' : '3020 without it, and on `HOST`, every address without it'}.
${access ? describeTokens(unit) : ''}${clients.length > 0 ? describeClients(unit, clients, access !== undefined) : ''}`;
};
