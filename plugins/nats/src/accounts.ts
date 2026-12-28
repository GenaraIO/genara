import type { EventFlow } from './flows.js';

/** How the rendered file names identities: Helm expressions in the chart, literals in a test. */
export type Identity = { trustDomain: string; namespace: string; natsNamespace: string };

const API = '$JS.API';
const PREFIX = 'JS.S.API';

type Kind = 'service' | 'stream';
type Grant = { kind: Kind; subject: string };

const q = (value: string) => JSON.stringify(value);
const spiffe = (id: Identity, namespace: string, serviceAccount: string) =>
  `spiffe://${id.trustDomain}/ns/${namespace}/sa/${serviceAccount}`;

/** What one service may reach in STREAMS, as its connections draw it. */
function grantsOf(flows: EventFlow[]): Map<string, Grant[]> {
  const grants = new Map<string, Grant[]>();
  const add = (service: string, kind: Kind, subject: string) => {
    if (!grants.has(service)) grants.set(service, [{ kind: 'service', subject: `${API}.INFO` }, { kind: 'stream', subject: `_INBOX_${service}.>` }]);
    // Several events of one stream share the durable of a service, and with it these lines.
    if (!grants.get(service)!.some((grant) => grant.subject === subject)) grants.get(service)!.push({ kind, subject });
  };
  for (const flow of flows) {
    for (const sender of flow.senders) add(sender, 'service', flow.subject);
    for (const { service, durable } of flow.receivers) {
      add(service, 'service', `${API}.STREAM.INFO.${flow.stream}`);
      add(service, 'service', `${API}.CONSUMER.INFO.${flow.stream}.${durable}`);
      add(service, 'service', `${API}.CONSUMER.MSG.NEXT.${flow.stream}.${durable}`);
      add(service, 'service', `$JS.ACK.${flow.stream}.${durable}.>`);
    }
  }
  return grants;
}

/**
 * accounts.conf for nats-server. STREAMS holds every stream and exports each subject only to the accounts
 * that need it; a service account imports exactly that, JetStream API calls under the prefix JS.S.API,
 * and receives pushes on its own inbox prefix _INBOX_<service>. Sorted, so a render is stable.
 */
export function accountsConf(flows: EventFlow[], id: Identity): string {
  const grants = grantsOf(flows);
  const services = [...grants.keys()].sort();

  const exported = new Map<string, { kind: Kind; accounts: Set<string> }>();
  for (const service of services) {
    for (const { kind, subject } of grants.get(service)!) {
      if (!exported.has(subject)) exported.set(subject, { kind, accounts: new Set() });
      exported.get(subject)!.accounts.add(service);
    }
  }
  const exports = [...exported.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([subject, { kind, accounts }]) => {
      const streamed = subject.includes('.MSG.NEXT.') ? ', response_type: stream' : '';
      return `    { ${kind}: ${q(subject)}${streamed}, accounts: [${[...accounts].sort().join(', ')}] }`;
    });

  const blocks = services.map((service) => {
    const imports = grants
      .get(service)!
      .map(({ kind, subject }) => {
        const to = kind === 'service' && subject.startsWith(API) ? `, to: ${q(PREFIX + subject.slice(API.length))}` : '';
        return `    { ${kind}: { account: STREAMS, subject: ${q(subject)} }${to} }`;
      })
      .sort();
    return [`${service}: {`, `  users: [ { user: ${q(spiffe(id, id.namespace, service))} } ]`, '  imports: [', ...imports, '  ]', '}'].join('\n');
  });

  return [
    'STREAMS: {',
    '  jetstream: enabled',
    `  users: [ { user: ${q(spiffe(id, id.natsNamespace, 'nack'))} } ]`,
    '  exports: [',
    ...exports,
    '  ]',
    '}',
    ...blocks,
    '',
  ].join('\n');
}
