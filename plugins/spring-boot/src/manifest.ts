import { defineManifest } from '@genara-io/plugin-sdk';

/** plugin.json is written from this (`bun run manifest`); tests/manifest.test.ts keeps the two equal. */
export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/spring-boot',
  version: '0.7.1',
  displayName: 'Spring Boot',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'A Spring Boot service per spec service: Maven build, records with Bean Validation, one controller with a stub per endpoint, and the project files.',
  vendor: 'Genara',
  category: 'framework',
  docsUrl: 'https://docs.spring.io/spring-boot/',
  engines: { genara: '^2.6.0', spec: '^12.0.0' },
  main: 'src/apply.ts',
  ownedPaths: [
    'services/*/pom.xml',
    'services/*/src/main/java/**',
    'services/*/src/main/resources/application.yml',
    'services/*/.env-example',
    'services/*/.gitignore',
  ],
  dependencies: {},
  extends: {},
  compatibleWith: {},
  conflictsWith: ['genara/spring-boot-service'],
  target: 'service',
  contributes: {
    // The whole runtime: no language plugin adds toolchain, images or the builder stage.
    runtime: {
      language: 'java',
      // Bare artifactIds: the import scan reads every <artifactId> of a pom (project-service java-stack.ts).
      detect: { files: ['pom.xml'], dependencies: ['spring-boot-starter-webmvc', 'spring-boot-starter-web'] },
      toolchain: {
        name: 'maven',
        image: 'maven:3.9.16-eclipse-temurin-25-noble@sha256:93b8a14ea2f412782e4e842651273b4d903e35cc496284f178fbbe2d67d00976',
        install: ['mvn -B -ntp dependency:go-offline'],
      },
      test: { run: ['mvn -B -ntp test'], junit: 'target/surefire-reports/*.xml' },
      container: {
        strategy: 'dockerfile',
        builder: {
          image: 'maven:3.9.16-eclipse-temurin-25-noble@sha256:93b8a14ea2f412782e4e842651273b4d903e35cc496284f178fbbe2d67d00976',
          copy: ['pom.xml', 'src'],
          run: ['mvn -B -ntp package -DskipTests', 'mkdir -p /build && cp target/app.jar /build/app.jar'],
        },
        image: 'eclipse-temurin:25-jre-noble@sha256:f3dd0838e69b881cc382237d5901e74ae3705b1056ad964b2e0e523b174fef99',
        env: { JAVA_TOOL_OPTIONS: '-XX:MaxRAMPercentage=75' },
        copy: [{ from: 'build', source: '/build/app.jar', target: './app.jar' }],
        entrypoint: ['java', '-jar', 'app.jar'],
        ignore: [
          '.git',
          '.gitignore',
          'target',
          '.idea',
          '*.iml',
          '.mvn/wrapper/maven-wrapper.jar',
          '*.log',
          'Dockerfile',
          '.dockerignore',
          '.env',
          '.env.*',
          'docker-compose*.yaml',
          'README.md',
        ],
      },
      features: {},
    },
  },
  migratesFrom: [],
});

export default manifestSource;
