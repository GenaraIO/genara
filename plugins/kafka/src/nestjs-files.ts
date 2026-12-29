import { HELPERS, type ResolvedDataType } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { createTypeScriptWriter, type TypeScriptWriter } from '@genara-io/plugin-sdk/writer';
import { type AppEvent, type AppEvents, listTopics } from './flows.js';

const list = (names: string[]): string => `[${names.map((name) => JSON.stringify(name)).join(', ')}]`;

// The predefined types as genara/nestjs writes them.
const TYPES: Record<string, string> = { STRING: 'string', NUMBER: 'number', DOUBLE: 'number', INTEGER: 'number', BOOLEAN: 'boolean', DATE: 'Date' };

// The names the file has of its own: a data type of the same name is imported under another one.
const OWN = ['CONSUMED_TOPICS', 'EventPayloads', 'Injectable', 'KafkaHandler', 'KafkaJS', 'KafkaService', 'Logger', 'OnApplicationBootstrap', 'OnModuleDestroy', 'OnModuleInit', 'PUBLISHED_TOPICS', 'UnreadableEvent'];

/** The type of a payload, imported from the file genara/nestjs writes for it. */
function useType(file: TypeScriptWriter, type: ResolvedDataType | undefined): string {
  if (!type) return 'unknown';
  if (type.isPredefined) return TYPES[type.name.toUpperCase()] ?? 'unknown';
  return file.use(`./dto/${HELPERS.kebab(type.name)}.dto`, HELPERS.pascal(type.name), { form: 'type' });
}

/** What each topic carries: events of one name share a topic, so it carries the payload of any of them. */
function buildPayloads(file: TypeScriptWriter, events: AppEvent[]): string {
  const byTopic = new Map(listTopics(events).map((topic) => [topic, [...new Set(events.filter((event) => event.topic === topic).map((event) => useType(file, event.payload)))]]));
  return [...byTopic].map(([topic, types]) => `  ${TYPESCRIPT.propertyName(topic)}: ${types.join(' | ')};\n`).join('');
}

const buildSender = (file: TypeScriptWriter, { topic, send, payload }: AppEvent): string => `
  async ${send}(payload: ${useType(file, payload)}, key?: string): Promise<void> {
    await this.publish(${TYPESCRIPT.stringLiteral(topic)}, payload, key);
  }
`;

export function kafkaService({ published, consumed }: AppEvents): string {
  const file = createTypeScriptWriter().declare(...OWN);
  const payloads = buildPayloads(file, consumed);
  const senders = published.map((event) => buildSender(file, event)).join('');
  // Last: what stands above adds to them.
  const imports = file.formatImports();
  return `import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { KafkaJS } from '@confluentinc/kafka-javascript';
${imports === '' ? '' : `${imports.trimEnd()}\n`}
// One topic per event of the spec; the connections decide which this service sends and reads.
export const PUBLISHED_TOPICS = ${list(listTopics(published))} as const;
export const CONSUMED_TOPICS = ${list(listTopics(consumed))} as const;

/** What each topic this service reads carries, as the JSON of its data type. */
export type EventPayloads = {${payloads === '' ? '' : `\n${payloads}`}};

export type KafkaHandler<Payload = unknown> = (payload: Payload, key: string | null) => Promise<void>;

/** Thrown by a handler whose event does not fit its data type: it is logged and left out, where any other error brings it back. */
export class UnreadableEvent extends Error {
  constructor(readonly fields: string[]) {
    super('the event does not fit its data type');
  }
}

@Injectable()
export class KafkaService implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(KafkaService.name);
  private readonly handlers = new Map<string, KafkaHandler[]>();
  private kafka!: KafkaJS.Kafka;
  private producer?: KafkaJS.Producer;
  private consumer?: KafkaJS.Consumer;

  async onModuleInit() {
    this.kafka = new KafkaJS.Kafka({
      kafkaJS: {
        brokers: (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(','),
        clientId: process.env.KAFKA_CLIENT_ID,
        ssl: process.env.KAFKA_SSL === 'true',
      },
    });
    // A list of the model has a length the compiler knows, and it refuses to compare that with another one.
    if ((PUBLISHED_TOPICS.length as number) === 0) return;
    this.producer = this.kafka.producer();
    await this.producer.connect();
  }

  // After every module ran onModuleInit, so handlers registered there are in place before the first message.
  async onApplicationBootstrap() {
    if ((CONSUMED_TOPICS.length as number) === 0) return;
    this.consumer = this.kafka.consumer({
      kafkaJS: { groupId: process.env.KAFKA_GROUP_ID ?? 'default', fromBeginning: false },
    });
    await this.consumer.connect();
    await this.consumer.subscribe({ topics: [...CONSUMED_TOPICS] });
    await this.consumer.run({
      eachMessage: async ({ topic, partition, message }) => {
        const handlers = this.handlers.get(topic);
        if (!handlers) {
          this.logger.warn(\`no handler for \${topic}\`);
          return;
        }
        // Without the content: an event can hold personal data. The place is enough to find it in Kafka.
        const skip = (reason: string) => this.logger.error(\`skipped \${topic}, partition \${partition}, offset \${message.offset}: \${reason}\`);
        const raw = message.value?.toString();
        let payload: unknown;
        try {
          payload = raw === undefined ? null : JSON.parse(raw);
        } catch {
          skip('no JSON');
          return;
        }
        for (const handler of handlers) {
          try {
            await handler(payload, message.key?.toString() ?? null);
          } catch (error) {
            if (!(error instanceof UnreadableEvent)) throw error;
            skip(\`\${error.message}\${error.fields.length > 0 ? \` (\${error.fields.join(', ')})\` : ''}\`);
          }
        }
      },
    });
  }

  async onModuleDestroy() {
    await this.consumer?.disconnect();
    await this.producer?.disconnect();
  }

  /** Several handlers of a topic run one after the other, in the order they came. */
  on<Topic extends (typeof CONSUMED_TOPICS)[number]>(topic: Topic, handler: KafkaHandler<EventPayloads[Topic]>): void {
    this.handlers.set(topic, [...(this.handlers.get(topic) ?? []), handler as KafkaHandler]);
  }

  async publish(topic: (typeof PUBLISHED_TOPICS)[number], payload: unknown, key?: string): Promise<void> {
    if (!this.producer) throw new Error('KafkaService has no producer: this service publishes no event');
    await this.producer.send({ topic, messages: [{ key, value: JSON.stringify(payload) }] });
  }
${senders}}
`;
}

/** The events have the names of the model, the code its own. */
export const useFieldNames = (source: string): string =>
  source
    .replace("from '@nestjs/common';\n", "from '@nestjs/common';\nimport { toCode, toModel } from './utils/field-names';\n")
    .replace('JSON.parse(raw)', 'JSON.parse(raw, toCode)')
    .replace('JSON.stringify(payload)', 'JSON.stringify(payload, toModel)');
