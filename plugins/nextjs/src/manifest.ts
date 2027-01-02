import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/nextjs',
  version: '0.22.0',
  displayName: 'Next.js UI for the monolith',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'Puts a Next.js app on top of the NestJS monolith, in the same process. Every GET endpoint of the UI service becomes a page, every endpoint an actor calls becomes a route handler, and the commands of the CLI service become a command line with a serve command. Pages and routes reach the services through the Nest app context, so calls between services stay in-process, and check the same callers. bun run serve starts the UI, bun run build makes one executable.',
  vendor: 'Genara',
  category: 'framework',
  docsUrl: 'https://nextjs.org/docs/app',
  frameworkVersion: '^16.4.6',
  engines: { genara: '^2.7.0', spec: '^14.0.0' },
  main: 'src/apply.ts',
  ownedPaths: [
    'services/*/package.json',
    'services/*/tsconfig.json',
    'services/*/next.config.mjs',
    'services/*/.gitignore',
    'services/*/src/server/access.ts',
    'services/*/src/server/app.ts',
    'services/*/src/server/data.ts',
    'services/*/src/app/**',
    'services/*/src/cli/main.ts',
  ],
  dependencies: { 'genara/nestjs': '>=0.7.0 <0.27.0' },
  extends: {},
  compatibleWith: {},
  conflictsWith: ['genara/nextjs-ui'],
  target: 'project',
  contributes: {
    options: [
      {
        kind: 'text',
        key: 'uiService',
        label: 'UI service',
        description: 'Name of the service whose GET endpoints become pages.',
        default: 'ui-service',
        // A service name: lowercase words joined by single dashes.
        pattern: '[a-z0-9]+(-[a-z0-9]+)*',
        maxLength: 60,
        placeholder: 'ui-service',
      },
      {
        kind: 'text',
        key: 'cliService',
        label: 'CLI service',
        description: 'Name of the service whose endpoints become commands of the command line.',
        default: 'cli-service',
        // A service name: lowercase words joined by single dashes.
        pattern: '[a-z0-9]+(-[a-z0-9]+)*',
        maxLength: 60,
        placeholder: 'cli-service',
      },
    ],
  },
});

export default manifestSource;
