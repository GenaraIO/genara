import { definePlugin, effectiveAccess, HELPERS, type PluginContext } from '@genara-io/plugin-sdk';

const byName = <T extends { name: string }>(entries: Record<string, T> | undefined): T[] =>
  Object.values(entries ?? {}).sort((a, b) => a.name.localeCompare(b.name));

const cell = (value: string | undefined): string => (value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

function typeName(ctx: PluginContext, id: string | undefined): string {
  const type = id ? (ctx.specData.dataTypes ?? {})[id] : undefined;
  return type ? type.name : '—';
}

function renderServices(ctx: PluginContext): string[] {
  const endpoints = Object.values(ctx.specData.endpoints ?? {});
  const responses = Object.values(ctx.specData.endpointResponseDataTypeAssociations ?? {});
  const lines: string[] = ['## Services', ''];

  for (const service of byName(ctx.specData.services)) {
    const own = endpoints
      .filter((endpoint) => endpoint.serviceId === service.id)
      .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));

    lines.push(`### ${service.name}`, '');
    if (service.description) lines.push(cell(service.description), '');
    if (own.length === 0) {
      lines.push('_No endpoints._', '');
      continue;
    }
    lines.push('| Method | Path | Body | Responds with |', '| --- | --- | --- | --- |');
    for (const endpoint of own) {
      const answers = responses
        .filter((entry) => entry.endpointId === endpoint.id)
        .sort((a, b) => a.httpStatusCode - b.httpStatusCode)
        .map((entry) => `${entry.httpStatusCode} ${typeName(ctx, entry.dataTypeId)}${entry.isArray ? '[]' : ''}`)
        .join(', ');
      lines.push(`| ${endpoint.method} | \`${endpoint.path}\` | ${typeName(ctx, endpoint.bodyDatatypeId)} | ${answers || '—'} |`);
    }
    lines.push('');
  }
  return lines;
}

function renderDataTypes(ctx: PluginContext): string[] {
  const fields = Object.values(ctx.specData.fields ?? {});
  const types = byName(ctx.specData.dataTypes).filter((type) => !type.isPredefined);
  if (types.length === 0) return [];

  const lines: string[] = ['## Data types', ''];
  for (const type of types) {
    lines.push(`### ${type.name}`, '');
    if (type.description) lines.push(cell(type.description), '');
    lines.push('| Field | Type | Required |', '| --- | --- | --- |');
    for (const field of fields.filter((f) => f.parentDataTypeId === type.id).sort((a, b) => a.name.localeCompare(b.name))) {
      lines.push(`| ${field.name} | ${typeName(ctx, field.dataTypeId)}${field.isArray ? '[]' : ''} | ${field.isRequired ? 'yes' : 'no'} |`);
    }
    lines.push('');
  }
  return lines;
}

function renderEvents(ctx: PluginContext): string[] {
  const events = byName(ctx.specData.events);
  if (events.length === 0) return [];
  return [
    '## Events',
    '',
    '| Event | Payload |',
    '| --- | --- |',
    ...events.map((event) => `| ${event.name} | ${typeName(ctx, event.payloadDataTypeId)} |`),
    '',
  ];
}

// Who may call whom, from the connections: one edge per service that may call an endpoint of another.
function renderAccess(ctx: PluginContext): string[] {
  const services = ctx.specData.services ?? {};
  const endpoints = ctx.specData.endpoints ?? {};
  const edges = new Set<string>();
  for (const call of effectiveAccess(ctx.specData).calls) {
    if (call.actorType !== 'SERVICE') continue;
    const caller = services[call.actorRef]?.name;
    const callee = services[endpoints[call.endpointId]?.serviceId ?? '']?.name;
    if (caller && callee) edges.add(`  ${HELPERS.camel(caller)}[${caller}] --> ${HELPERS.camel(callee)}[${callee}]`);
  }
  if (edges.size === 0) return [];
  return ['## Who calls whom', '', '```mermaid', 'flowchart LR', ...[...edges].sort(), '```', ''];
}

// Who may call an endpoint from outside, from the connections of actors. One nobody at all is connected to is closed.
function renderRoles(ctx: PluginContext): string[] {
  const services = ctx.specData.services ?? {};
  const endpoints = ctx.specData.endpoints ?? {};
  const rows = new Map<string, { roles: Set<string>; anyToken: boolean; isPublic: boolean }>();
  const rowOf = (endpointId: string) => {
    const endpoint = endpoints[endpointId];
    if (!endpoint) return undefined;
    const service = services[endpoint.serviceId]?.name ?? endpoint.serviceId;
    const key = `| ${cell(service)} | ${endpoint.method} | \`${endpoint.path}\``;
    const row = rows.get(key) ?? { roles: new Set<string>(), anyToken: false, isPublic: false };
    rows.set(key, row);
    return row;
  };
  for (const call of effectiveAccess(ctx.specData).calls) {
    if (call.actorType === 'ROLE') rowOf(call.endpointId)?.roles.add(call.actorRef);
    else if (call.actorType === 'AUTHENTICATED') {
      const row = rowOf(call.endpointId);
      if (row) row.anyToken = true;
    } else if (call.actorType === 'PUBLIC') {
      const row = rowOf(call.endpointId);
      if (row) row.isPublic = true;
    }
  }
  const called = new Set(Object.values(ctx.specData.connections ?? {}).flatMap(({ from, to }) => (to.type === 'endpoint' && from.type !== 'event' ? [to.id] : [])));
  for (const endpointId of Object.keys(endpoints)) if (!called.has(endpointId)) rowOf(endpointId);
  if (rows.size === 0) return [];
  const describe = (row: { roles: Set<string>; anyToken: boolean; isPublic: boolean }): string => {
    if (row.isPublic) return 'anyone (public)';
    const allowed = [...[...row.roles].sort().map((name) => `\`${name}\``), ...(row.anyToken ? ['any valid token'] : [])];
    return allowed.length > 0 ? allowed.join(', ') : 'nobody (closed)';
  };
  const lines = [...rows.entries()].map(([key, row]) => `${key} | ${describe(row)} |`).sort();
  return [
    '## Roles',
    '',
    'A caller whose token carries one of these roles may call the endpoint. "any valid token" lets every signed-in caller in, "anyone (public)" needs no token; "nobody (closed)" marks an endpoint closed until a connection lets a caller in.',
    '',
    '| Service | Method | Path | Roles |',
    '| --- | --- | --- | --- |',
    ...lines,
    '',
  ];
}

export default definePlugin({
  async apply(run) {
    // The document is about the model, not about the apps a workload makes of it.
    const ctx = { ...run, specData: run.modelData ?? run.specData };
    const { name, description } = ctx.specData;
    const lines = [
      `# ${name} — architecture`,
      '',
      ...(description ? [description, ''] : []),
      '_Generated from the specification; edits here are overwritten on the next export._',
      '',
      ...renderServices(ctx),
      ...renderDataTypes(ctx),
      ...renderEvents(ctx),
      ...renderAccess(ctx),
      ...renderRoles(ctx),
    ];
    await ctx.workspace.write('docs/ARCHITECTURE.md', `${lines.join('\n').replace(/\n+$/, '')}\n`);
  },
});
