import type { ServiceTopics } from './flows.js';

export const ENV_MARKER = '# Kafka (io.genara.kafka)';

export const envBlock = (serviceName: string): string => `
${ENV_MARKER}
KAFKA_BROKERS=localhost:9092
KAFKA_CLIENT_ID=${serviceName}
KAFKA_GROUP_ID=${serviceName}
KAFKA_SSL=false
`;

const list = (names: string[]): string => `[${names.map((name) => JSON.stringify(name)).join(', ')}]`;

export const kafkaService = ({ published, consumed }: ServiceTopics): string => `import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { KafkaJS } from '@confluentinc/kafka-javascript';

// One topic per event of the spec; the workflow arrows decide which this service sends and reads.
export const PUBLISHED_TOPICS = ${list(published)} as const;
export const CONSUMED_TOPICS = ${list(consumed)} as const;

export type KafkaHandler = (payload: unknown, key: string | null) => Promise<void>;

@Injectable()
export class KafkaService implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(KafkaService.name);
  private readonly handlers = new Map<string, KafkaHandler>();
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
    if (PUBLISHED_TOPICS.length === 0) return;
    this.producer = this.kafka.producer();
    await this.producer.connect();
  }

  // After every module ran onModuleInit, so handlers registered there are in place before the first message.
  async onApplicationBootstrap() {
    if (CONSUMED_TOPICS.length === 0) return;
    this.consumer = this.kafka.consumer({
      kafkaJS: { groupId: process.env.KAFKA_GROUP_ID ?? 'default', fromBeginning: false },
    });
    await this.consumer.connect();
    await this.consumer.subscribe({ topics: [...CONSUMED_TOPICS] });
    await this.consumer.run({
      eachMessage: async ({ topic, message }) => {
        const handler = this.handlers.get(topic);
        if (!handler) {
          this.logger.warn(\`no handler for \${topic}\`);
          return;
        }
        const raw = message.value?.toString();
        await handler(raw === undefined ? null : JSON.parse(raw), message.key?.toString() ?? null);
      },
    });
  }

  async onModuleDestroy() {
    await this.consumer?.disconnect();
    await this.producer?.disconnect();
  }

  on(topic: (typeof CONSUMED_TOPICS)[number], handler: KafkaHandler): void {
    this.handlers.set(topic, handler);
  }

  async publish(topic: (typeof PUBLISHED_TOPICS)[number], payload: unknown, key?: string): Promise<void> {
    if (!this.producer) throw new Error('KafkaService has no producer: this service publishes no event');
    await this.producer.send({ topic, messages: [{ key, value: JSON.stringify(payload) }] });
  }
}
`;
