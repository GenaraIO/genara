import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/kafka',
  version: '0.17.0',
  displayName: 'Kafka',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'A Kafka client for a NestJS service, installed per service: KafkaService on the Confluent client, one topic per event of the spec, producing the events this service sends and consuming the ones it receives, as its workflow arrows draw them.',
  vendor: 'Genara',
  category: 'messaging',
  docsUrl: 'https://github.com/confluentinc/confluent-kafka-javascript',
  engines: { genara: '^2.6.0', spec: '^12.0.0' },
  main: 'src/apply.ts',
  ownedPaths: [
    'services/*/src/kafka.service.ts',
    'services/*/.env-example',
    'services/*/package.json',
    'services/*/src/app.module.ts',
  ],
  dependencies: { 'genara/nestjs': '>=0.7.0 <0.14.0' },
  extends: {},
  compatibleWith: {},
  conflictsWith: [],
  target: 'project',
  scope: ['service'],
});

export default manifestSource;
