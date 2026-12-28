import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/kafka',
  version: '0.22.1',
  displayName: 'Kafka',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'Sends and receives the events of the model over Kafka, one topic per event. A service gets a typed method per event it sends, and what it receives goes to the methods its connections name; an event that does not fit its data type is logged and left out. Clients: the Confluent client in NestJS, aiokafka in FastAPI, spring-kafka in Spring Boot, franz-go in Gin.',
  vendor: 'Genara',
  category: 'messaging',
  docsUrl: 'https://github.com/confluentinc/confluent-kafka-javascript',
  engines: { genara: '^2.7.0', spec: '^14.0.0' },
  main: 'src/apply.ts',
  ownedPaths: [
    'services/*/src/kafka.service.ts',
    'services/*/.env-example',
    'services/*/package.json',
    'services/*/src/app.module.ts',
    'services/*/app/kafka.py',
    'services/*/requirements.txt',
    'services/*/pom.xml',
    'services/*/src/main/java/**/kafka/Kafka*.java',
    'services/*/src/main/resources/application.yml',
    'services/*/internal/kafka/kafka.go',
    'services/*/go.mod',
    'services/*/go.sum',
  ],
  dependencies: {},
  extends: { 'genara/fastapi': '>=1.27.0 <1.29.0', 'genara/gin': '>=0.21.0 <0.23.0', 'genara/nestjs': '>=0.23.0 <0.25.0', 'genara/spring-boot': '>=0.15.0 <0.17.0' },
  compatibleWith: {},
  conflictsWith: [],
  target: 'project',
  appliesTo: ['event'],
  contributes: { messaging: { name: 'Kafka', variables: ['KAFKA_BROKERS', 'KAFKA_CLIENT_ID', 'KAFKA_GROUP_ID', 'KAFKA_SSL'] } },
});

export default manifestSource;
