import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/envoy',
  version: '0.22.0',
  displayName: 'Front door (Envoy)',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'One stock Envoy as the single origin in front of every exposed service: it routes /<workload>/… to each one and strips identity headers. An endpoint World (the public actor) may call is public; every other path gets 403 until an authorization plugin wires ext_authz in. Per service: one workload may be served at / (catchAll), session-keyed paths may keep the cookie (cookiePrefixes). Additional hosts reach the same origin. Spans go to the collector globalEnv.OTEL_EXPORTER_OTLP_ENDPOINT names.',
  vendor: 'Genara',
  category: 'networking',
  docsUrl: 'https://www.envoyproxy.io/docs/envoy/v1.39.0/',
  engines: { genara: '^2.7.0', spec: '^13.0.0' },
  main: 'src/apply.ts',
  ownedPaths: [
    'deployment-config/app/templates/edge-proxy.yaml',
    'deployment-config/app/values-edge.yaml',
    'deployment-config/app/GENESIS-CHECKLISTE.md',
  ],
  dependencies: {
    'genara/helm': '^1.23.0',
  },
  extends: {},
  compatibleWith: {},
  conflictsWith: ['genara/edge-proxy'],
  target: 'project',
  contributes: {
    options: [
      {
        kind: 'number',
        key: 'maxDownstreamConnections',
        label: 'Open client connections',
        description:
          'Above this the overload manager stops accepting new connections instead of letting the proxy run out of memory.',
        default: 1024,
        min: 16,
        max: 65536,
      },
      {
        kind: 'boolean',
        key: 'catchAll',
        label: 'Serve this service at /',
        description:
          'Per service: the one exposed workload the origin serves without a path prefix, as a browser frontend needs. Public like a static site; at most one.',
        default: false,
      },
      {
        kind: 'paths',
        key: 'cookiePrefixes',
        label: 'Paths that keep the session cookie',
        description:
          'Per service, relative to its prefix: authorized paths whose backend reads the session cookie itself, such as a session list or logout. Every other authorized path loses the cookie before the backend.',
        default: [],
        placeholder: 'sessions',
        maxEntries: 20,
      },
      {
        kind: 'texts',
        key: 'hosts',
        label: 'Additional hosts',
        description:
          'More host names that reach the same origin as the project host: each gets its own HTTPRoute entry and the same routes at the front door. Lowercase DNS names such as www.example.com.',
        default: [],
        // A DNS name: dot-separated labels of lowercase letters, digits and dashes, no dash at either end of a label.
        pattern: '[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+',
        maxLength: 200,
        placeholder: 'www.example.com',
        maxEntries: 10,
      },
    ],
  },
});

export default manifestSource;
