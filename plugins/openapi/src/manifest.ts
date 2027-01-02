import { defineManifest } from '@genara-io/plugin-sdk';

/** plugin.json is written from this (`bun run manifest`); tests/manifest.test.ts keeps the two equal. */
export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/openapi',
  version: '0.7.0',
  displayName: 'OpenAPI',
  icon: 'braces',
  description:
    'Every app shows its API as an OpenAPI document at /docs-json and as a page at /docs: NestJS, FastAPI, Spring Boot and Gin. The document holds the routes, types, enums and rules of the model. In an app that checks its callers it asks for a valid token, and it says which routes do. Without this plugin an app shows neither. It takes the place of genara/swagger.',
  vendor: 'Genara',
  category: 'api',
  docsUrl: 'https://spec.openapis.org/oas/latest.html',
  engines: { genara: '^2.7.0', spec: '^14.0.0' },
  main: 'src/apply.ts',
  ownedPaths: [
    'services/*/src/swagger.ts',
    'services/*/src/main.ts',
    'services/*/src/**/*.controller.ts',
    'services/*/package.json',
    'services/*/nest-cli.json',
    'services/*/app/main.py',
    'services/*/app/document.py',
    'services/*/pom.xml',
    'services/*/src/main/java/**/*.java',
    'services/*/src/main/resources/application.yml',
    'services/*/internal/api/routes.go',
    'services/*/internal/api/document.go',
    'services/*/internal/api/document.json',
  ],
  dependencies: {},
  // Soft: each app is changed after the plugin that writes it. The upper ends are close, since this one replaces parts of their files.
  extends: {
    'genara/nestjs': '>=0.7.0 <0.27.0',
    'genara/fastapi': '>=1.24.0 <1.32.0',
    'genara/gin': '>=0.18.0 <0.26.0',
    'genara/spring-boot': '>=0.12.0 <0.21.0',
  },
  compatibleWith: {},
  conflictsWith: ['genara/swagger'],
  target: 'project',
  appliesTo: ['service'],
  contributes: {},
});

export default manifestSource;
