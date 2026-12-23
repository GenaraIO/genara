import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/mongoose',
  version: '0.17.1',
  displayName: 'Mongoose',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'Mongoose for a NestJS app: one @Schema class per collection of every MongoDB database its workflows connect it to (the whole project as one app: every database), a module per MongoDB database of genara/mongodb (a group of databases shares one) with MongooseModule wiring, and the connection variable. The collections, validators and migrate script come from genara/mongodb.',
  vendor: 'Genara',
  category: 'persistence',
  docsUrl: 'https://docs.nestjs.com/techniques/mongodb',
  engines: { genara: '^2.6.0', spec: '^12.0.0' },
  main: 'src/apply.ts',
  ownedPaths: [
    'services/*/src/*/*.schema.ts',
    'services/*/src/*/*.mongo.module.ts',
    'services/*/src/app.module.ts',
    'services/*/package.json',
    'services/*/.env-example',
    'services/*/.env.example',
  ],
  dependencies: {
    'genara/nestjs': '>=0.7.0 <0.13.0',
    'genara/mongodb': '^2.17.0',
  },
  extends: {},
  compatibleWith: {},
  conflictsWith: ['genara/monolith-mongodb'],
  target: 'project',
  scope: ['service', 'database'],
  contributes: {
    detect: { files: ['package.json'], dependencies: ['mongoose', '@nestjs/mongoose'] },
    persistence: [
      {
        id: 'mongodb',
        scope: 'collection',
        binding: 'database',
        name: 'MongoDB',
        mark: 'Mg',
        description: 'Document collections in MongoDB, reached through Mongoose schema classes registered per database.',
        tags: ['embedded docs', 'indexes', 'validation'],
        library: { name: 'Mongoose', detail: '@nestjs/mongoose · @Schema classes' },
      },
    ],
  },
});

export default manifestSource;
