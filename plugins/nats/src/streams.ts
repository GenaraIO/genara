import type { EventFlow } from './flows.js';

/** Per-stream settings from the plugin config; every key is optional and falls back to NATS defaults. */
export type StreamSettings = { names: Record<string, string>; limits: Record<string, { maxAge: string; maxBytes: string }>; workqueue: Set<string> };

// "plugin.job=PLUGIN_JOBS": a subject prefix of dot-separated tokens, then a stream name in capitals, digits and underscores.
const NAME_ENTRY = /^([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)=([A-Z0-9_]+)$/;
// "USER=2160h/64Mi": a stream name, then a NATS duration and a byte size with an optional Ki/Mi/Gi suffix.
const LIMIT_ENTRY = /^([A-Z0-9_]+)=(\d+[smh])\/(\d+(?:Ki|Mi|Gi)?)$/;

const UNITS: Record<string, number> = { Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30 };
// Splits "64Mi" into its number and unit suffix; a bare number is bytes.
const toBytes = (size: string) => {
  const [, value, unit] = /^(\d+)(Ki|Mi|Gi)?$/.exec(size)!;
  return String(Number(value) * (unit ? UNITS[unit]! : 1));
};

/** Reads the three list options; an entry in the wrong shape fails the render instead of being dropped. */
export function streamSettings(options: Record<string, unknown>): StreamSettings {
  const list = (key: string) => (Array.isArray(options[key]) ? (options[key] as string[]) : []);
  const names: StreamSettings['names'] = {};
  for (const entry of list('streamNames')) {
    const match = NAME_ENTRY.exec(entry);
    if (!match) throw new Error(`streamNames: "${entry}" is not <subject prefix>=<STREAM>`);
    names[match[1]!] = match[2]!;
  }
  const limits: StreamSettings['limits'] = {};
  for (const entry of list('streamLimits')) {
    const match = LIMIT_ENTRY.exec(entry);
    if (!match) throw new Error(`streamLimits: "${entry}" is not <STREAM>=<maxAge>/<maxBytes>`);
    limits[match[1]!] = { maxAge: match[2]!, maxBytes: toBytes(match[3]!) };
  }
  return { names, limits, workqueue: new Set(list('workqueueStreams')) };
}

/** Applies a name override: the longest configured prefix of the subject wins over the default stream. */
export function withStreamNames(flows: EventFlow[], names: Record<string, string>): EventFlow[] {
  const prefixes = Object.keys(names).sort((a, b) => b.length - a.length);
  return flows.map((flow) => {
    const prefix = prefixes.find((candidate) => flow.subject === candidate || flow.subject.startsWith(`${candidate}.`));
    return prefix ? { ...flow, stream: names[prefix]! } : flow;
  });
}

// Kubernetes object names: lower-case, every underscore of the stream name becomes a dash (PLUGIN_JOBS -> plugin-jobs).
const resourceName = (stream: string) => stream.toLowerCase().replace(/_/g, '-');

/** NACK Stream and Consumer objects in the STREAMS account: one stream per name, one durable per receiver with all its events of the stream. */
export function streamResources(flows: EventFlow[], settings: StreamSettings): string {
  const streams = new Map<string, Set<string>>();
  for (const flow of flows) {
    if (!streams.has(flow.stream)) streams.set(flow.stream, new Set());
    streams.get(flow.stream)!.add(flow.subject);
  }
  const docs: string[] = [];
  for (const [stream, subjects] of [...streams.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const limit = settings.limits[stream];
    docs.push(
      [
        'apiVersion: jetstream.nats.io/v1beta2',
        'kind: Stream',
        'metadata:',
        `  name: ${resourceName(stream)}`,
        'spec:',
        `  name: ${stream}`,
        `  subjects: ${JSON.stringify([...subjects].sort().map((subject) => `${subject}.>`).concat([...subjects].sort()))}`,
        `  retention: ${settings.workqueue.has(stream) ? 'workqueue' : 'limits'}`,
        '  storage: file',
        ...(limit ? [`  maxAge: ${limit.maxAge}`, `  maxBytes: ${limit.maxBytes}`] : []),
      ].join('\n'),
    );
  }
  const consumers = new Map<string, { stream: string; durable: string; subjects: string[] }>();
  for (const { stream, subject, receivers } of flows) {
    for (const { durable } of receivers) {
      const key = `${stream}/${durable}`;
      consumers.set(key, { stream, durable, subjects: [...(consumers.get(key)?.subjects ?? []), subject] });
    }
  }
  for (const { stream, durable, subjects } of consumers.values()) {
    docs.push(
      [
        'apiVersion: jetstream.nats.io/v1beta2',
        'kind: Consumer',
        'metadata:',
        `  name: ${resourceName(stream)}-${durable}`,
        'spec:',
        `  streamName: ${stream}`,
        `  durableName: ${durable}`,
        subjects.length === 1 ? `  filterSubject: ${subjects[0]}` : `  filterSubjects: ${JSON.stringify(subjects)}`,
        '  ackPolicy: explicit',
      ].join('\n'),
    );
  }
  return docs.join('\n---\n') + '\n';
}
