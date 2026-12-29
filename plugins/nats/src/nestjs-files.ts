import { HELPERS, type ResolvedDataType } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { createTypeScriptWriter, type TypeScriptWriter } from '@genara-io/plugin-sdk/writer';
import type { App } from './app.js';
import { type AppEvent, listByName } from './flows.js';

const text = (value: string): string => TYPESCRIPT.stringLiteral(value);

// The predefined types as genara/nestjs writes them.
const TYPES: Record<string, string> = { STRING: 'string', NUMBER: 'number', DOUBLE: 'number', INTEGER: 'number', BOOLEAN: 'boolean', DATE: 'Date' };

// The names the file has of its own: a data type of the same name is imported under another one.
const OWN = [
  'APP', 'AckPolicy', 'CONSUMED', 'Consumer', 'EventPayloads', 'IDLE_MS', 'Injectable', 'JetStreamApiError', 'JetStreamManager', 'JetStreamOptions', 'JsMsg', 'Logger', 'NatsConnection', 'NatsHandler', 'NatsService',
  'NodeConnectionOptions', 'OnApplicationBootstrap', 'OnModuleDestroy', 'OnModuleInit', 'PUBLISHED', 'Place', 'RETRY_MS', 'RequestError', 'RetentionPolicy', 'SIGN_MS', 'STREAMS', 'UnreadableEvent',
  'buildOptions', 'connect', 'existsSync', 'isKeptByNone', 'jetstream', 'jetstreamManager', 'join', 'parse', 'readPrefix', 'skipMissing',
];

/** The type of a payload, imported from the file genara/nestjs writes for it. */
function useType(file: TypeScriptWriter, type: ResolvedDataType | undefined): string {
  if (!type) return 'unknown';
  if (type.isPredefined) return TYPES[type.name.toUpperCase()] ?? 'unknown';
  return file.use(`./dto/${HELPERS.kebab(type.name)}.dto`, HELPERS.pascal(type.name), { form: 'type' });
}

/** What each event carries: those of one name are one message, so it carries the payload of any of them. */
const buildPayloads = (file: TypeScriptWriter, events: AppEvent[]): string =>
  listByName(events)
    .map(({ name }) => `  ${TYPESCRIPT.propertyName(name)}: ${[...new Set(events.filter((event) => event.name === name).map((event) => useType(file, event.payload)))].join(' | ')};\n`)
    .join('');

const buildSender = (file: TypeScriptWriter, { name, send, payload }: AppEvent): string => `
  async ${send}(payload: ${useType(file, payload)}): Promise<void> {
    await this.publish(${text(name)}, payload);
  }
`;

const buildPlaces = (events: AppEvent[]): string => {
  const lines = listByName(events).map(({ name, stream, subject }) => `  ${TYPESCRIPT.propertyName(name)}: { stream: ${text(stream)}, subject: ${text(subject)} },\n`);
  return lines.length === 0 ? '{}' : `{\n${lines.join('')}}`;
};

export function natsService({ name, events: { published, consumed }, streams }: App): string {
  const file = createTypeScriptWriter().declare(...OWN);
  const payloads = buildPayloads(file, consumed);
  const senders = published.map((event) => buildSender(file, event)).join('');
  // Last: what stands above adds to them.
  const imports = file.formatImports();
  return `import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AckPolicy, jetstream, JetStreamApiError, jetstreamManager, RetentionPolicy } from '@nats-io/jetstream';
import type { Consumer, JetStreamManager, JetStreamOptions, JsMsg } from '@nats-io/jetstream';
import { connect, RequestError } from '@nats-io/transport-node';
import type { NatsConnection, NodeConnectionOptions } from '@nats-io/transport-node';
${imports === '' ? '' : `${imports.trimEnd()}\n`}
// What NATS knows this service by: its copies share the events.
const APP = ${text(name)};

type Place = { stream: string; subject: string };

// The events of the model by name; the connections decide which this service sends and reads.
export const PUBLISHED = ${buildPlaces(published)} as const satisfies Record<string, Place>;
export const CONSUMED = ${buildPlaces(consumed)} as const satisfies Record<string, Place>;

// All subjects of these streams, also those of other services: whoever comes first creates the stream.
const STREAMS: Record<string, { subjects: string[]; retention: RetentionPolicy }> = {
${streams.map((stream) => `  ${TYPESCRIPT.propertyName(stream.name)}: { subjects: [${stream.subjects.map(text).join(', ')}], retention: RetentionPolicy.${stream.isWorkQueue ? 'Workqueue' : 'Limits'} },\n`).join('')}};

// An event whose handler failed comes again after this time; others go on meanwhile.
const RETRY_MS = 5_000;
// Without a sign for 30 seconds NATS hands an event to another copy of the service.
const SIGN_MS = 10_000;
// After this time without an event the service looks whether NATS still knows it.
const IDLE_MS = 30_000;

/** What each event this service reads carries, as the JSON of its data type. */
export type EventPayloads = {${payloads === '' ? '' : `\n${payloads}`}};

export type NatsHandler<Payload = unknown> = (payload: Payload) => Promise<void>;

/** Thrown by a handler whose event does not fit its data type: it is logged and left out, where any other error brings it back. */
export class UnreadableEvent extends Error {
  constructor(readonly fields: string[], reason = 'the event does not fit its data type') {
    super(reason);
  }
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text || 'null');
  } catch {
    // The error of JSON.parse quotes the event.
    throw new UnreadableEvent([], 'no JSON');
  }
}

/** A tls:// address brings the certificate of SPIRE along, where the pod has one; it is read again for every connection. */
function buildOptions(): NodeConnectionOptions {
  const servers = (process.env.NATS_URL ?? 'nats://localhost:4222').split(',');
  const locate = (file: string): string => join(process.env.SPIFFE_CERT_DIR || '/certs/spiffe', file);
  const hasCertificate = servers.some((server) => server.startsWith('tls://')) && existsSync(locate('fullchain.pem'));
  return {
    servers,
    name: APP,
    maxReconnectAttempts: -1,
    ...(process.env.NATS_INBOX_PREFIX ? { inboxPrefix: process.env.NATS_INBOX_PREFIX } : {}),
    ...(hasCertificate ? { tls: { certFile: locate('fullchain.pem'), keyFile: locate('privkey.pem'), caFile: locate('bundle.pem') } } : {}),
  };
}

const readPrefix = (): JetStreamOptions => (process.env.NATS_JS_API_PREFIX ? { apiPrefix: process.env.NATS_JS_API_PREFIX } : {});

const skipMissing = (error: unknown): undefined => {
  if (error instanceof JetStreamApiError && error.status === 404) return undefined;
  throw error;
};

const isKeptByNone = (error: unknown): boolean => error instanceof Error && error.cause instanceof RequestError && error.cause.isNoResponders();

@Injectable()
export class NatsService implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(NatsService.name);
  private readonly handlers = new Map<string, NatsHandler[]>();
  private readonly working = new Set<Promise<void>>();
  private connection!: NatsConnection;
  private isClosing = false;

  async onModuleInit() {
    this.connection = await connect(buildOptions());
  }

  // After every module ran onModuleInit, so handlers registered there are in place before the first message.
  async onApplicationBootstrap() {
    for (const stream of new Set(Object.values<Place>(CONSUMED).map((place) => place.stream))) {
      void this.read(stream, await this.openConsumer(stream));
    }
  }

  /** The events in work are finished, the next ones are left to other copies of the service. */
  async onModuleDestroy() {
    this.isClosing = true;
    await Promise.all(this.working);
    await this.connection?.drain();
  }

  /** Several handlers of an event run one after the other, in the order they came. */
  on<Event extends keyof typeof CONSUMED & string>(event: Event, handler: NatsHandler<EventPayloads[Event]>): void {
    const { subject }: Place = CONSUMED[event];
    this.handlers.set(subject, [...(this.handlers.get(subject) ?? []), handler as NatsHandler]);
  }

  /** Returns once a stream has the event. */
  async publish(event: keyof typeof PUBLISHED, payload: unknown): Promise<void> {
    const { stream, subject }: Place = PUBLISHED[event];
    const send = () => jetstream(this.connection, readPrefix()).publish(subject, JSON.stringify(payload ?? null));
    try {
      await send();
    } catch (error) {
      if (!isKeptByNone(error)) throw error;
      await this.ensureStream(await this.openManager(), stream);
      await send();
    }
  }

  private openManager(): Promise<JetStreamManager> {
    return jetstreamManager(this.connection, { ...readPrefix(), checkAPI: false });
  }

  /** Creates a stream, or gives it the subjects it lacks. */
  private async ensureStream(manager: JetStreamManager, name: string): Promise<void> {
    const { subjects, retention } = STREAMS[name];
    const stream = await manager.streams.info(name).catch(skipMissing);
    if (!stream) await manager.streams.add({ name, subjects, retention });
    else await manager.streams.update(name, { subjects: [...new Set([...stream.config.subjects, ...subjects])] });
  }

  /** The place of this service in a stream. Where the platform created it, the service only looks it up. */
  private async openConsumer(stream: string): Promise<Consumer> {
    const manager = await this.openManager();
    const subjects = [...new Set(Object.values<Place>(CONSUMED).flatMap((place) => (place.stream === stream ? [place.subject] : [])))];
    const known = await manager.consumers.info(stream, APP).catch(skipMissing);
    const filters = known?.config.filter_subjects ?? [known?.config.filter_subject];
    const isIncomplete = subjects.some((subject) => !filters.includes(subject));
    if (isIncomplete || filters.length > subjects.length) {
      const create = () => manager.consumers.add(stream, { durable_name: APP, filter_subjects: subjects, ack_policy: AckPolicy.Explicit });
      try {
        await create().catch(() => this.ensureStream(manager, stream).then(create));
      } catch (error) {
        // One that gets more than the service reads will do.
        if (isIncomplete) throw error;
      }
    }
    return await jetstream(this.connection, readPrefix()).consumers.get(stream, APP);
  }

  private async read(stream: string, opened: Consumer): Promise<void> {
    let consumer: Consumer | undefined = opened;
    while (!this.isClosing) {
      try {
        consumer ??= await this.openConsumer(stream);
        const message = await consumer.next({ expires: IDLE_MS });
        if (!message) consumer = undefined;
        else if (this.isClosing) message.nak();
        else await this.track(this.handle(message));
      } catch (error) {
        if (this.isClosing) return;
        this.logger.error(\`cannot read \${stream}, it is tried again\`, error instanceof Error ? error.stack : String(error));
        consumer = undefined;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
  }

  private async track(work: Promise<void>): Promise<void> {
    this.working.add(work);
    await work.finally(() => this.working.delete(work));
  }

  private async handle(message: JsMsg): Promise<void> {
    // Without the content: an event can hold personal data. The place is enough to find it in NATS.
    const place = \`\${message.subject}, stream \${message.info.stream}, message \${message.seq}\`;
    const handlers = this.handlers.get(message.subject);
    if (!handlers) {
      this.logger.warn(\`no handler for \${place}, it comes again\`);
      message.nak(RETRY_MS);
      return;
    }
    const reasons = new Set<string>();
    const sign = setInterval(() => message.working(), SIGN_MS);
    try {
      for (const handler of handlers) {
        try {
          await handler(parse(message.string()));
        } catch (error) {
          if (!(error instanceof UnreadableEvent)) throw error;
          reasons.add(\`\${error.message}\${error.fields.length > 0 ? \` (\${error.fields.join(', ')})\` : ''}\`);
        }
      }
      for (const reason of reasons) this.logger.error(\`skipped \${place}: \${reason}\`);
      message.ack();
    } catch (error) {
      this.logger.error(\`\${place} failed and comes again\`, error instanceof Error ? error.stack : String(error));
      message.nak(RETRY_MS);
    } finally {
      clearInterval(sign);
    }
  }
${senders}}
`;
}

/** The events have the names of the model, the code its own. */
export const useFieldNames = (source: string): string =>
  source
    .replace("from '@nestjs/common';\n", "from '@nestjs/common';\nimport { toCode, toModel } from './utils/field-names';\n")
    .replace("JSON.parse(text || 'null')", "JSON.parse(text || 'null', toCode)")
    .replace('JSON.stringify(payload ?? null)', 'JSON.stringify(payload ?? null, toModel)');
