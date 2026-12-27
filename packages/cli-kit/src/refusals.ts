// What a refused API call means for the person at the command line: a sentence and the command that comes next.
// The API's own code stays in the message, in parentheses, for scripts and for a search.

import { ProjectSpecificationSchema } from '@genara-io/model';

// A noun of the command line as a key of the specification: a dash and the letter after it become that letter upper case.
const toSpecKey = (noun: string): string => noun.replace(/-([a-z])/g, (_dash, letter: string) => letter.toUpperCase());

/** Whether `genara model schema <resource>` answers for the resource: it names a part of the specification. */
const isSpecPart = (resource: string | undefined): resource is string => !!resource && toSpecKey(resource) in ProjectSpecificationSchema.shape;

export type RefusalBody = { code?: string; message?: string; error?: string; details?: { field?: string; code?: string }[] };
export type Explained = { message: string; hint?: string };

const PROJECT_SERVICES = new Set(['project-service', 'project-local', 'history-service', 'history-local', 'plugin-service', 'code-generator-service']);

// Resources kept under a service: services/<id>/endpoints/<id> is about the endpoint, not the service.
const SERVICE_CHILDREN = new Set(['endpoints']);

/** The resource a path names, as the command line spells it (services, data-types, endpoints …), and the id after it. */
export function resourceOf(path: string): { resource?: string; id?: string } {
  const segments = path.split('?')[0]!.split('/').filter(Boolean);
  // /<service>/<project>/<resource>/<id>…: the project-scoped services; else /<resource>/<id>.
  const start = PROJECT_SERVICES.has(segments[0] ?? '') ? 2 : 0;
  const child = segments[start] === 'services' && SERVICE_CHILDREN.has(segments[start + 2] ?? '') ? start + 2 : start;
  return { resource: segments[child], id: segments[child + 1] };
}

const singular = (resource: string): string => resource.replace(/-/g, ' ').replace(/ies$/, 'y').replace(/s$/, '');

/** The command-line resource a noun names, when it is a part of the specification: data type → data-types, function → functions. */
const resourceNamed = (noun: string): string | undefined => {
  const kebab = noun.replace(/ /g, '-');
  const plural = /y$/.test(kebab) ? kebab.replace(/y$/, 'ies') : /s$/.test(kebab) ? `${kebab}es` : `${kebab}s`;
  return isSpecPart(plural) ? plural : undefined;
};

const BUILT_IN = ['STRING', 'INTEGER', 'DOUBLE', 'BOOLEAN', 'DATE'] as const;

/** One letter added, dropped, swapped or changed: STRNG for STRING, BOOLAEN for BOOLEAN. */
function closeTo(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const rest = (x: string, y: string) => x.slice(i + 1) === y.slice(i + 1) || x.slice(i + 1) === y.slice(i) || x.slice(i) === y.slice(i + 1);
  return rest(a, b) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

// A database name of the model: 2 to 63 small letters, digits and dashes, a letter first and no dash last.
const RESOURCE_NAME = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** A name the API takes for the one it refused: ClinicDB and clinic_db become clinic-db, 2nd shop becomes nd-shop. */
const suggestName = (name: string): string =>
  name
    // A small letter or digit before a capital: the c and D of clinicDb.
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    // Everything that is no small letter and no digit: _, spaces, dots.
    .replace(/[^a-z0-9]+/g, '-')
    // What stands before the first letter, and dashes at the end.
    .replace(/^[^a-z]+|-+$/g, '');

const quoted = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? `"${value}"` : undefined);

/** The sentence and the next command for a refusal, or null when nothing better than the raw answer is known. */
export function explainRefusal(input: { method: string; path: string; status: number; body: RefusalBody; sent?: unknown }): Explained | null {
  // Some refusals carry their code only on the field they are about: { details: [{ field: 'name', code: 'ERR_…' }] }.
  const code = input.body.code ?? input.body.details?.find((detail) => detail.code?.startsWith('ERR_'))?.code ?? '';
  const { resource, id } = resourceOf(input.path);
  const noun = resource ? singular(resource) : 'entry';
  const commands = resource ? `genara model ${resource}` : 'genara model';
  const givenName = (input.sent as { name?: unknown } | undefined)?.name;
  const sentName = quoted(givenName);
  const details = input.body.details ?? [];
  const fields = details.map((detail) => detail.field).filter((field): field is string => !!field);

  if (/_NAME_EXISTS$|_EXISTS$|_DUPLICATE$/.test(code)) {
    return {
      message: `${sentName ? `the ${noun} ${sentName}` : `this ${noun}`} exists already`,
      hint: `Change it with \`${commands} update <id>\` (\`${commands} list\` shows the ids), or choose another name.`,
    };
  }
  if (/_NOT_FOUND$/.test(code) || (input.status === 404 && !code)) {
    const what = code.replace(/^ERR_/, '').replace(/_NOT_FOUND$/, '').toLowerCase().replace(/_/g, ' ') || noun;
    // The code names what is missing, which need not be what the path is about: an endpoint naming an unknown data type.
    const missing = what === noun ? resource : (resourceNamed(what) ?? resource);
    // Plugins are no part of `genara model`.
    if (missing === 'plugins') return { message: 'this project has no such plugin', hint: '`genara plugin list` shows the catalog, `genara ls` the plugins of this project.' };
    const listed = missing ? `genara model ${missing}` : 'genara model';
    // What is missing is the entry of the path, or one the input names: serviceId for a service.
    const named = what === noun ? id : (input.sent as Record<string, unknown> | undefined)?.[`${toSpecKey(what.replace(/ /g, '-'))}Id`];
    return { message: `no ${what}${typeof named === 'string' && named !== '' ? ` ${named}` : ''} in this project`, hint: `\`${listed} list\` shows what there is.` };
  }
  if (code === 'ERR_CONNECTION_IN_FLOWS') {
    const many = id === 'revoke-all';
    return {
      message: many ? 'flows draw some of these connections' : 'flows draw the connection',
      hint: many ? 'Add --yes to take them off the flows too.' : `\`genara model connections can-delete ${id ?? '<id>'}\` names them; add --yes to take it off them too.`,
    };
  }
  if (/_IN_USE$|_REFERENCED$|_HAS_DEPENDENTS$/.test(code)) {
    return {
      message: `the ${noun} is still used by other parts of the model`,
      hint: `\`${commands} can-delete ${id ?? '<id>'}\` shows by what; \`${commands} delete ${id ?? '<id>'} --yes\` deletes it with them.`,
    };
  }
  if (code === 'ERR_SERVICE_HAS_NO_RECEIVER') {
    const sent = input.sent as { serviceId?: unknown } | undefined;
    const service = typeof sent?.serviceId === 'string' && sent.serviceId !== '' ? sent.serviceId : '<service>';
    return {
      message: `service ${service} has no endpoint or function yet, and --all connects to those`,
      hint:
        `Create an endpoint first, then run this command again: ` +
        `\`genara model endpoints create --service ${service} --name <name> --method GET --path /<path>\`.`,
    };
  }
  if (code === 'ERR_FIELD_TYPE_UNKNOWN') {
    const typed = ((input.sent as { fields?: { type?: unknown }[] } | undefined)?.fields ?? []).map((field) => field.type).find((type): type is string => typeof type === 'string' && /^[A-Za-z]+$/.test(type) && !BUILT_IN.includes(type as never));
    const near = typed ? BUILT_IN.find((type) => closeTo(typed.toUpperCase(), type)) : undefined;
    if (typed) return { message: `unknown field type "${typed}"`, hint: near ? `Did you mean ${near}?` : `Built-in types: ${BUILT_IN.join(', ')}; else the id of a data type.` };
    return { message: 'a field names a type that does not exist', hint: 'Built-in types: STRING, INTEGER, DOUBLE, BOOLEAN, DATE (`genara model predefined-data-types list`); else the id of a data type.' };
  }
  if (code === 'ERR_RESOURCE_NAME_INVALID') {
    const suggested = typeof givenName === 'string' ? suggestName(givenName) : '';
    return {
      message: `${sentName ?? 'this'} is no valid name for a ${noun}`,
      hint: `Use 2 to 63 lower-case letters, digits and dashes, starting with a letter${RESOURCE_NAME.test(suggested) ? `: ${suggested}` : ''}.`,
    };
  }
  if (code === 'ERR_PLUGIN_CONFIG_INVALID') {
    return { message: 'the plugin has no such option, or the option not this value', hint: '`genara plugin show <plugin>` lists its options with their values.' };
  }
  if (code === 'ERR_VALIDATION' || code.endsWith('_INVALID')) {
    const list = fields.length > 0 ? `: ${[...new Set(fields)].slice(0, 5).join(', ')}${fields.length > 5 ? ' …' : ''}` : '';
    const schema = isSpecPart(resource) ? ` \`genara model schema ${resource}\` shows its fields and allowed values.` : '';
    return { message: `the input was refused${list}`, hint: `The help of the command shows each option with an example (\`--help\`).${schema}` };
  }
  if (input.status === 401) return { message: 'the login was refused', hint: 'Run `genara login` again, or pass a token that is still valid.' };
  if (input.status === 403) return { message: 'this account may not do that here', hint: 'Ask an owner of the project for access, or log in with another account (`genara login`).' };
  return null;
}
