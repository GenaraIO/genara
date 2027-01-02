import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/valkey',
  version: '0.16.2',
  displayName: 'Valkey',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'Runs Valkey, the BSD-licensed Redis fork, as an external tool: a StatefulSet with the upstream image and a volume, every capability dropped, a Service for the Redis protocol port and the network rules its connections draw. Install it on a tool of the project. With genara/nestjs, every NestJS app with an arrow to the tool gets an ioredis client in its app module, reading <TOOL>_URL.',
  vendor: 'Genara',
  category: 'infrastructure',
  docsUrl: 'https://valkey.io/docs/',
  engines: { genara: '^2.7.0', spec: '^14.0.0' },
  main: 'src/apply.ts',
  ownedPaths: [
    'deployment-config/app/templates/tools-valkey.yaml',
    'deployment-config/tools/*.valkey.acl.sh',
    'services/*/src/*.valkey.service.ts',
    'services/*/.env-example',
    'services/*/package.json',
    'services/*/src/app.module.ts',
  ],
  dependencies: {
    'genara/helm': '^1.30.0',
  },
  // Soft: the clients go into the NestJS apps; a project without NestJS still gets the tool.
  extends: { 'genara/nestjs': '>=0.7.0 <0.27.0' },
  compatibleWith: {},
  conflictsWith: ['genara/valkey-nestjs', 'genara/redis'],
  target: 'project',
  appliesTo: ['service', 'externalTool'],
  contributes: {
    externalTool: {
      name: 'Valkey',
      description: 'The key-value store. A workflow arrow may name its Redis protocol port (resp), or the tool as a whole.',
      endpoints: [{ key: 'resp', name: 'Redis protocol', description: 'Port 6379: commands, pub/sub and streams over RESP.' }],
    },
    options: [
      {
        kind: 'text',
        key: 'image',
        label: 'Image',
        description: 'The upstream image with a fixed tag, never latest, and optionally its digest: the plugin version and this reference together say what runs.',
        default: 'valkey/valkey:9.1.4-alpine@sha256:56729e68bdda139cbd3f6a2538683dc3523325fc5711ea1a379938f1b37893f0',
        // An image reference: a repository path, a colon and a tag, optionally followed by @sha256 and 64 hex digits.
        pattern: '[a-z0-9][a-z0-9./_-]*:[A-Za-z0-9._-]+(@sha256:[0-9a-f]{64})?',
        maxLength: 200,
        placeholder: 'valkey/valkey:9.1.4-alpine',
      },
      {
        kind: 'text',
        key: 'storage',
        label: 'Storage',
        description: 'The size of the volume that holds the append-only file, as a Kubernetes quantity.',
        default: '5Gi',
        // A Kubernetes storage quantity: a positive whole number and a binary unit.
        pattern: '[1-9][0-9]*(Mi|Gi|Ti)',
        maxLength: 12,
        placeholder: '5Gi',
      },
      {
        kind: 'text',
        key: 'memory',
        label: 'Memory',
        description: 'The memory the container requests and is limited to; Valkey keeps its data in memory, so size it for the data set. No maxmemory is set: a full container is restarted by the kernel.',
        default: '256Mi',
        // A Kubernetes memory quantity: a positive whole number and a binary unit.
        pattern: '[1-9][0-9]*(Mi|Gi|Ti)',
        maxLength: 12,
        placeholder: '256Mi',
      },
      {
        kind: 'boolean',
        key: 'persistence',
        label: 'Keep the keys across a restart',
        description: 'On, Valkey writes an append-only file to the volume and replays it at start. Off, the volume stays empty and a restart starts from nothing, which is right for a pure cache.',
        default: true,
      },
    ],
  },
});

export default manifestSource;
