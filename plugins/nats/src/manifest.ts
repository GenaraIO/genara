import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/nats',
  version: '0.10.0',
  displayName: 'NATS accounts',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'One NATS account per service identity: every stream lives in one STREAMS account, and each service imports only what its workflow arrows draw — publishing an event it emits, pulling and acking its own durable for an event it consumes.',
  vendor: 'Genara',
  category: 'infrastructure',
  docsUrl: 'https://docs.nats.io/learn/security/cross-account',
  engines: { genara: '^2.6.0', spec: '^12.0.0' },
  main: 'src/apply.ts',
  ownedPaths: ['deployment-config/app/templates/nats-accounts.yaml', 'deployment-config/app/templates/nats-streams.yaml'],
  dependencies: {},
  extends: { 'genara/helm': '^1.15.0' },
  compatibleWith: {},
  conflictsWith: [],
  target: 'project',
  contributes: {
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
