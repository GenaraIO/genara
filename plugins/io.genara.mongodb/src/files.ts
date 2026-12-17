// "order-db" → "ORDER_DB_DATABASE_URL": the key helm-chart and compose-backend set.
// The regex turns every dash into an underscore.
export const buildEnvKey = (database: string): string => `${database.toUpperCase().replace(/-/g, '_')}_DATABASE_URL`;

export const databaseDir = (database: string): string => `databases/${database}`;

// Versions match io.genara.mongoose; mongodb is what migrate.mjs imports.
export const buildPackageJson = (database: string): string =>
  `${JSON.stringify(
    {
      name: `${database}-database`,
      private: true,
      scripts: { 'migrate:deploy': 'node migrate.mjs' },
      dependencies: { mongodb: '^7.0.0' },
    },
    null,
    2,
  )}\n`;

export const buildReadme = (database: string, members: string[] = [database]): string => `# ${database} database (MongoDB)

The collections come from ${members.map((member) => `\`${member}\``).join(', ')} in Genara. \`collections.json\` holds, per collection, the
\`$jsonSchema\` validator and the indexes; it is regenerated on every export.

## Migrations

MongoDB has no schema to alter, so there are no migration files. \`migrate.mjs\` makes the database
match \`collections.json\` and is safe to run on every deploy:

\`\`\`sh
bun install
${buildEnvKey(database)}=mongodb://… bun run migrate:deploy
\`\`\`

It reads \`${buildEnvKey(database)}\`, else \`MONGODB_URI\`. It creates missing collections, sets each
validator and creates, replaces or drops indexes so that they match. Documents are never changed: a
field that becomes required only applies to writes.
`;

export const buildPipeline = (database: string): string => `spec:
  inputs:
    unit:
      default: ${database}-database
---

include:
  - local: 'services/.gitlab-ci-service-base.yml'
    inputs:
      unit: $[[ inputs.unit ]]

variables:
  SERVICE_NAME: $[[ inputs.unit ]]
  SERVICE_PATH: databases/${database}

"$[[ inputs.unit ]]:test":
  stage: test
  image: node:24-bookworm-slim
  before_script:
    - cd "$SERVICE_PATH"
  script:
    - node --check migrate.mjs
    - node -e "JSON.parse(require('fs').readFileSync('collections.json', 'utf8'))"
`;

export const buildMigrateDockerfile = (database: string): string => `# syntax=docker/dockerfile:1
# Sets collections, validators and indexes of the database ${database}: node migrate.mjs.
# Build it from the project root: docker build -f databases/${database}/Dockerfile.migrate .
FROM node:24-bookworm-slim
WORKDIR /app
COPY databases/${database}/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY databases/${database}/migrate.mjs databases/${database}/collections.json ./
USER 65532
ENV HOME=/tmp
CMD ["node", "migrate.mjs"]
`;
