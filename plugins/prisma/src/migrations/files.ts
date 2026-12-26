// "order-db" → "ORDER_DB_DATABASE_URL": the key genara/helm and genara/docker-compose set.
// The regex turns every dash into an underscore.
export const buildEnvKey = (name: string): string => `${name.toUpperCase().replace(/-/g, '_')}_DATABASE_URL`;

/** The config of the deploy of one PostgreSQL database: the schema next to it, the SQL of genara/postgresql in migrations/. The migrate steps of compose and the chart set DATABASE_URL. */
export const POSTGRES_CONFIG = `import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
`;

// prisma is a runtime dependency here: the migrate image installs with --production and runs its CLI.
export const buildPackageJson = (group: string): string =>
  `${JSON.stringify(
    {
      name: `${group}-database`,
      private: true,
      scripts: {
        'migrate:deploy': 'prisma migrate deploy',
        'migrate:diff': 'prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script',
        validate: 'prisma validate',
      },
      dependencies: { dotenv: '^17.2.2', prisma: '^7.8.0' },
    },
    null,
    2,
  )}\n`;

/** Which file does what in the folder of one PostgreSQL database. */
export const buildReadme = (group: string, members: string[]): string => `# ${group} database

Holds ${members.map((member) => `\`${member}\``).join(', ')}. The SQL in \`migrations/\` comes from genara/postgresql:
the first migration, then one per sync. \`prisma/schema.prisma\` is the same tables as a Prisma schema, regenerated on
every export. Prisma applies the migrations; the migrate step of compose and the cluster runs exactly \`migrate:deploy\`.

| Script | What it does |
| --- | --- |
| \`migrate:deploy\` | Applies pending migrations. |
| \`migrate:diff\` | Shows the SQL between the database and the schema without writing anything. |
| \`validate\` | Checks the schema. |
`;

// Node slim rather than distroless: `prisma migrate deploy` spawns the engine binary and needs openssl.
export const DOCKERFILE_MIGRATE = `# syntax=docker/dockerfile:1
# Migration image of one database: runs \`prisma migrate deploy\` as a sync job before the services roll out.
FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \\
  && rm -rf /var/lib/apt/lists/* \\
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --chown=1000:1000 node_modules ./node_modules
COPY --chown=1000:1000 prisma ./prisma
COPY --chown=1000:1000 migrations ./migrations
COPY --chown=1000:1000 package.json prisma.config.ts ./
USER 1000
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]
`;

// The unit's own pipeline; the drift gate and the migrate image are appended to it.
export const buildUnitPipeline = (group: string): string => `spec:
  inputs:
    unit:
      default: ${group}-database
---

include:
  - local: 'services/.gitlab-ci-service-base.yml'
    inputs:
      unit: $[[ inputs.unit ]]

variables:
  SERVICE_NAME: $[[ inputs.unit ]]
  SERVICE_PATH: databases/${group}

"$[[ inputs.unit ]]:test":
  stage: test
  image: oven/bun:1.3.14
  variables:
    DATABASE_URL: 'postgresql://user:password@localhost:5432/unused'
  before_script:
    - cd "$SERVICE_PATH"
  script:
    - !reference [.bun-install, script]
    - bunx prisma validate
`;

const buildSidecar = (postgresMajor: string): string => `  services:
    - name: postgres:${postgresMajor}
      alias: db
  variables:
    POSTGRES_USER: user
    POSTGRES_PASSWORD: password
    POSTGRES_DB: service_db
    DATABASE_URL: 'postgresql://user:password@db:5432/service_db'`;

// Exit code 2 from `migrate diff --exit-code` means "the schema is ahead of the migrations".
export const buildDriftJob = (postgresMajor: string): string => `
# --- appended by genara/prisma ---
"$[[ inputs.unit ]]:migrations:drift":
  stage: test
  image: oven/bun:1.3.14
${buildSidecar(postgresMajor)}
  before_script:
    - cd "$SERVICE_PATH"
  script:
    - !reference [.bun-install, script]
    - bunx prisma migrate deploy
    - bunx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script --exit-code || { echo "the migrations do not reach schema.prisma (SQL above)"; exit 1; }
`;

export const buildDeriveJob = (postgresMajor: string): string => `
"$[[ inputs.unit ]]:migrations:derive":
  stage: test
  when: manual
  image: oven/bun:1.3.14
${buildSidecar(postgresMajor)}
  before_script:
    - cd "$SERVICE_PATH"
    - command -v git >/dev/null || { apt-get update && apt-get install -y --no-install-recommends git; }
  script:
    - test -n "$MIGRATIONS_PUSH_TOKEN" || { echo "MIGRATIONS_PUSH_TOKEN missing (a project access token with write_repository)"; exit 1; }
    - !reference [.bun-install, script]
    - bunx prisma migrate deploy
    - name="$(date -u +%Y%m%d%H%M%S)_spec"
    - mkdir -p "migrations/$name"
    - bunx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script --output "migrations/$name/migration.sql" --exit-code; rc=$?; [ "$rc" -eq 2 ] || { rm -rf "migrations/$name"; echo "nothing to derive"; exit "$rc"; }
    - git add migrations
    - git -c user.name=genara-migrations -c user.email=migrations@genara.local commit -m "chore($SERVICE_NAME): migration $name derived from schema.prisma"
    - git push "https://oauth2:$MIGRATIONS_PUSH_TOKEN@$CI_SERVER_HOST/$CI_PROJECT_PATH.git" "HEAD:$CI_COMMIT_BRANCH"
`;

export const IMAGE_JOBS = `
# --- appended by genara/prisma ---
"$[[ inputs.unit ]]:build:migrate":
  stage: build
  needs: ["$[[ inputs.unit ]]:test"]
  image: oven/bun:1.3.14
  variables:
    PRISMA_CLI_BINARY_TARGETS: 'linux-arm64-openssl-3.0.x,debian-openssl-3.0.x'
  before_script:
    - cd "$SERVICE_PATH"
  script:
    - bun install --frozen-lockfile --production
  artifacts:
    expire_in: 2h
    paths:
      - "$SERVICE_PATH/node_modules/"
      - "$SERVICE_PATH/prisma/"

"$[[ inputs.unit ]]:image:migrate:amd64":
  extends: .image-migrate
  tags: [amd64]
  variables:
    ARCHTAG: amd64

"$[[ inputs.unit ]]:image:migrate:arm64":
  extends: .image-migrate
  tags: [arm64]
  variables:
    ARCHTAG: arm64

"$[[ inputs.unit ]]:manifest:migrate":
  extends: .manifest-migrate
`;

export const BASE_CI_TEMPLATES = `
# --- appended by genara/prisma ---
.image-migrate:
  stage: package
  needs: ["$[[ inputs.unit ]]:build:migrate"]
  image:
    name: ghcr.io/osscontainertools/kaniko:v1.29.0-debug@sha256:350929376b8a69afb1d8b362086c809e4ef6799fa1bcb317c2806ae1447b3845
    entrypoint: [""]
  script:
    - test -n "$SERVICE_NAME" || { echo "SERVICE_NAME missing"; exit 1; }
    - mkdir -p /kaniko/.docker
    - printf '{"auths":{"%s":{"auth":"%s"}}}' "$CI_REGISTRY" "$(printf '%s:%s' "$CI_REGISTRY_USER" "$CI_REGISTRY_PASSWORD" | base64 | tr -d '\\n')" > /kaniko/.docker/config.json
    - >-
      /kaniko/executor
      --context "$CI_PROJECT_DIR/$SERVICE_PATH"
      --dockerfile "$CI_PROJECT_DIR/$SERVICE_PATH/Dockerfile.migrate"
      --custom-platform "linux/$ARCHTAG"
      --destination "$CI_REGISTRY_IMAGE/$SERVICE_NAME:migrate-$CI_COMMIT_SHORT_SHA-$ARCHTAG"

.manifest-migrate:
  stage: manifest
  needs: ["$[[ inputs.unit ]]:image:migrate:amd64", "$[[ inputs.unit ]]:image:migrate:arm64"]
  image:
    name: gcr.io/go-containerregistry/crane/debug:v0.21.9
    entrypoint: [""]
  script:
    - echo "$CI_REGISTRY_PASSWORD" | crane auth login "$CI_REGISTRY" -u "$CI_REGISTRY_USER" --password-stdin
    - crane index append -t "$CI_REGISTRY_IMAGE/$SERVICE_NAME:migrate-$CI_COMMIT_SHORT_SHA" -m "$CI_REGISTRY_IMAGE/$SERVICE_NAME:migrate-$CI_COMMIT_SHORT_SHA-amd64" -m "$CI_REGISTRY_IMAGE/$SERVICE_NAME:migrate-$CI_COMMIT_SHORT_SHA-arm64"
    - crane tag "$CI_REGISTRY_IMAGE/$SERVICE_NAME:migrate-$CI_COMMIT_SHORT_SHA" migrate
`;

/** The schema `prisma migrate deploy` needs next to the migrations of a SQLite file: a datasource, no models (the SQL is the truth). */
export const SQLITE_SCHEMA = `// Complete as it is: only the migrations next to it are applied. The models are in the schema of each service.
datasource db {
  provider = "sqlite"
}
`;

/** The config of the migrate image, which installs prisma next to it; the file comes from the env key genara/helm and genara/docker-compose set. */
export const buildSqliteConfig = (file: string): string => `import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: process.env["${buildEnvKey(file)}"],
  },
});
`;

/** Migrate image of one SQLite file, built from the project root: prisma migrate deploy over databases/<file>/prisma/migrations. */
export const buildSqliteMigrateImage = (file: string): string => `# syntax=docker/dockerfile:1
# Applies the migrations of the SQLite file ${file}: prisma migrate deploy over databases/${file}/prisma/migrations.
# Build it from the project root: docker build -f databases/${file}/Dockerfile.migrate .
FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install --no-audit --no-fund prisma@^7.8.0 && mkdir -p /data && chown 65532:65532 /data
COPY databases/${file}/prisma.config.ts ./
COPY databases/${file}/prisma ./prisma
USER 65532
ENV HOME=/tmp
ENV ${buildEnvKey(file)}=file:/data/${file}.db
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]
`;
