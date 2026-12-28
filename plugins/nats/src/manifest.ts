import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/nats',
  version: '0.12.1',
  displayName: 'NATS',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'Sends and receives the events of the model over NATS JetStream. A service gets a typed method per event it sends, and what it receives goes to the methods its connections name; an event that does not fit its data type is logged and left out. With genara/helm each service gets an account that reaches only the events it is connected with. Clients: nats.js in NestJS, nats-py in FastAPI, jnats in Spring Boot, nats.go in Gin.',
  vendor: 'Genara',
  category: 'messaging',
  docsUrl: 'https://docs.nats.io/nats-concepts/jetstream',
  engines: { genara: '^2.7.0', spec: '^14.0.0' },
  main: 'src/apply.ts',
  ownedPaths: [
    'deployment-config/app/templates/nats-accounts.yaml',
    'deployment-config/app/templates/nats-streams.yaml',
    'services/*/src/nats.service.ts',
    'services/*/.env-example',
    'services/*/package.json',
    'services/*/src/app.module.ts',
    'services/*/app/nats.py',
    'services/*/requirements.txt',
    'services/*/pom.xml',
    'services/*/src/main/java/**/nats/Nats*.java',
    'services/*/internal/nats/nats.go',
    'services/*/go.mod',
    'services/*/go.sum',
  ],
  dependencies: {},
  extends: { 'genara/fastapi': '>=1.27.0 <1.29.0', 'genara/gin': '>=0.21.0 <0.23.0', 'genara/helm': '^1.15.0', 'genara/nestjs': '>=0.23.0 <0.25.0', 'genara/spring-boot': '>=0.15.0 <0.17.0' },
  compatibleWith: {},
  conflictsWith: [],
  target: 'project',
  appliesTo: ['event'],
  contributes: {
    messaging: { name: 'NATS', variables: ['NATS_URL'] },
    options: [
      {
        kind: 'paths',
        key: 'streamNames',
        label: 'Stream names',
        description: 'Overrides the default stream of a subject prefix, one <prefix>=<STREAM> per line, e.g. plugin.job=PLUGIN_JOBS.',
        default: [],
        maxEntries: 50,
      },
      {
        kind: 'paths',
        key: 'streamLimits',
        label: 'Stream limits',
        description: 'Retention per stream, one <STREAM>=<maxAge>/<maxBytes> per line, e.g. USER=2160h/64Mi.',
        default: [],
        maxEntries: 50,
      },
      {
        kind: 'paths',
        key: 'workqueueStreams',
        label: 'Work-queue streams',
        description: 'Streams whose message is gone once one consumer acks it, e.g. PLUGIN_JOBS.',
        default: [],
        maxEntries: 50,
      },
    ],
  },
});

export default manifestSource;
