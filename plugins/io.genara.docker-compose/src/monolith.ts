import type { AppGraph, Graph, PhysicalResource } from '@genara-io/plugin-sdk';
import {
  MONGO_IMAGE,
  POSTGRES_IMAGE,
  REFUSAL_EXPLANATION,
  acknowledgeRefusals,
  composeHeader,
  envFile,
  guaranteeTable,
  guarantees,
  type GuaranteeCheck,
} from './compose.js';

/** The database plugins of PostgreSQL and MongoDB; the clients in the app are io.genara.prisma's and io.genara.mongoose's. */
export const POSTGRESQL_PLUGIN = 'genara/postgresql';
export const MONGODB_PLUGIN = 'genara/mongodb';
export const MONOLITH_SQLITE = 'genara/monolith-sqlite';
/** The persistence plugin that puts the databases in SQLite files by group; its files are databases/<group>/. */
export const SQLITE_PLUGIN = 'genara/sqlite';


const DATABASE_USER = 'app';
const POSTGRES_PASSWORD = 'POSTGRES_PASSWORD';
const MONGO_PASSWORD = 'MONGO_PASSWORD';

/** What the one app and its database containers need, derived from the graph and the installed persistence plugins. */
export type MonolithPlan = {
  /** The folder of the app, services/<group>. */
  dir: string;
  port: number;
  secrets: string[];
  env: Record<string, string>;
  postgres: string[];
  /** The PostgreSQL databases io.genara.postgresql migrates with psql; the others run Prisma's deploy. */
  psql: string[];
  sqlite: string[];
  /** The files of genara/sqlite: one per group, with the databases in it. */
  sqliteFiles: { name: string; members: string[] }[];
  mongodb: string[];
};

// "order-db" becomes "ORDER_DB_DATABASE_URL": the key io.genara.prisma and the migrate steps read.
// The regex turns every dash into an underscore.
const buildUrlKey = (database: string): string => `${database.toUpperCase().replace(/-/g, '_')}_DATABASE_URL`;
// io.genara.mongoose reads MONGODB_URI for one database, ORDER_DB_MONGODB_URI for each of several.
// The regex turns every dash into an underscore.
const buildMongoKey = (database: string, several: boolean): string => (several ? `${database.toUpperCase().replace(/-/g, '_')}_MONGODB_URI` : 'MONGODB_URI');
const buildPostgresUrl = (database: string): string =>
  `postgresql://${DATABASE_USER}:\${${POSTGRES_PASSWORD}:?set ${POSTGRES_PASSWORD} in .env}@postgres:5432/${database}`;
// authSource=admin: the user is the root user MONGO_INITDB_ROOT_* creates in the admin database.
const buildMongoUrl = (database: string): string =>
  `mongodb://${DATABASE_USER}:\${${MONGO_PASSWORD}:?set ${MONGO_PASSWORD} in .env}@mongo:27017/${database}?authSource=admin`;

// A double-quoted YAML string; compose interpolates "$", so a literal one is written "$$".
// Matches every dollar sign and nothing else.
const buildLiteral = (value: string): string => JSON.stringify(value).replace(/\$/g, () => '$$');

/** One process has one environment: the variables of every service are merged, and a clash is an error. */
function mergeVariables(graph: Graph): { secrets: string[]; env: Record<string, string> } {
  const env = new Map<string, { value: string; service: string }>();
  for (const workload of graph.workloads) {
    for (const [key, value] of Object.entries(workload.env)) {
      const seen = env.get(key);
      if (seen && seen.value !== value) {
        throw new Error(`variable ${key} has different values for ${seen.service} and ${workload.name}, and the monolith is one process with one environment`);
      }
      env.set(key, { value, service: workload.name });
    }
  }
  return {
    secrets: [...new Set(graph.workloads.flatMap((workload) => workload.secrets))].sort(),
    env: Object.fromEntries([...env].sort(([left], [right]) => left.localeCompare(right)).map(([key, entry]) => [key, entry.value])),
  };
}

export function buildMonolithPlan(graph: AppGraph, layout: PhysicalResource[], installed: ReadonlySet<string>, sqliteFiles: MonolithPlan['sqliteFiles'] = [], psql: ReadonlySet<string> = new Set()): MonolithPlan {
  // By kind, not by engine: a database of another kind has no engine and must never land in the PostgreSQL list.
  const names = (kind: 'relational' | 'collection'): string[] => layout.filter((database) => database.kind === kind).map((database) => database.name);
  return {
    // The first workload carries basePort; the monolith has one listener and takes that one.
    dir: graph.workloads[0]!.dir,
    port: graph.workloads[0]!.port,
    ...mergeVariables(graph),
    postgres: installed.has(POSTGRESQL_PLUGIN) ? names('relational') : [],
    psql: installed.has(POSTGRESQL_PLUGIN) ? names('relational').filter((name) => psql.has(name)) : [],
    sqlite: installed.has(MONOLITH_SQLITE) ? names('relational') : [],
    sqliteFiles: installed.has(SQLITE_PLUGIN) ? sqliteFiles : [],
    mongodb: installed.has(MONGODB_PLUGIN) ? names('collection') : [],
  };
}

const OVERRIDDEN_NOTES: Record<string, (unenforced: boolean, serverless: boolean) => string> = {
  'Service-to-service call': () => 'Calls between services are direct calls inside the one app process, so there is no network hop to restrict.',
  'Relational database': (unenforced, serverless) =>
    `${serverless ? 'SQLite files in a named volume, no database server.' : 'One server container per engine with a named volume, one database per spec database or group.'} ${
      unenforced ? 'The one app logs in as a single user, so a read-only arrow is not enforced here.' : 'Every arrow is read-write.'
    }`,
};

/** The existing guarantee table over the real database layout, with the object store refused: the monolith plugins write no bucket client. */
export function buildMonolithGuarantees(graph: Graph, layout: PhysicalResource[], acknowledged: boolean, serverless = false): GuaranteeCheck[] {
  const checks = guarantees({ ...graph, databases: layout }, false).map((check): GuaranteeCheck => {
    const note = OVERRIDDEN_NOTES[check.guarantee];
    if (note) return { ...check, note: note(check.verdict !== 'met', serverless) };
    if (check.guarantee === 'Object storage' && graph.buckets.length > 0) {
      return { ...check, verdict: 'refused', note: 'The monolith export renders no object store, and the monolith has no bucket client to reach one.' };
    }
    return check;
  });
  return acknowledged ? acknowledgeRefusals(checks) : checks;
}

const hardening = [
  `    # The closest compose has to the platform's pod security baseline. Nothing enforces it.`,
  `    read_only: true`,
  `    cap_drop: ["ALL"]`,
  `    security_opt: ["no-new-privileges:true"]`,
  `    tmpfs: ["/tmp"]`,
];

// Where the app finds the SQLite files; the volume is the same one the migrate containers mount at /data.
const SQLITE_APP_DIR = '/app/data';

// The runtime user of the app image (distroless nonroot); it owns /app/data in both Dockerfile stages.
const RUNTIME_USER = `    user: "65532:65532"`;

const buildAppBlock = (plan: MonolithPlan): string => {
  const waits = [
    ...(plan.postgres.length > 0 ? [['postgres', 'service_healthy']] : []),
    ...(plan.mongodb.length > 0 ? [['mongo', 'service_healthy']] : []),
    ...[...plan.postgres, ...plan.mongodb, ...plan.sqlite, ...plan.sqliteFiles.map((file) => file.name)].map((database) => [`migrate-${database}`, 'service_completed_successfully']),
  ].sort(([left], [right]) => left!.localeCompare(right!));
  const networks = [...(plan.mongodb.length > 0 ? ['app-to-mongo'] : []), ...(plan.postgres.length > 0 ? ['app-to-postgres'] : [])];
  return [
    `  app:`,
    `    build:`,
    `      context: ../../${plan.dir}`,
    `    restart: unless-stopped`,
    RUNTIME_USER,
    ...hardening,
    `    environment:`,
    `      PORT: "${plan.port}"`,
    // The image has to listen beyond loopback for the published port to reach it.
    `      HOST: "0.0.0.0"`,
    ...plan.secrets.map((key) => `      ${key}: \${${key}:?set ${key} in .env}`),
    ...Object.entries(plan.env).map(([key, value]) => `      ${key}: ${buildLiteral(value)}`),
    ...plan.postgres.map((database) => `      ${buildUrlKey(database)}: "${buildPostgresUrl(database)}"`),
    ...plan.mongodb.map((database) => `      ${buildMongoKey(database, plan.mongodb.length > 1)}: "${buildMongoUrl(database)}"`),
    ...plan.sqliteFiles.map((file) => `      ${buildUrlKey(file.name)}: "file:${SQLITE_APP_DIR}/${file.name}.db"`),
    ...(waits.length > 0 ? [`    depends_on:`, ...waits.flatMap(([name, condition]) => [`      ${name}:`, `        condition: ${condition}`])] : []),
    // Loopback only: the monolith is for one person on one machine.
    `    ports:`,
    `      - "127.0.0.1:${plan.port}:${plan.port}"`,
    ...(plan.sqlite.length > 0 || plan.sqliteFiles.length > 0 ? [`    volumes:`, `      - app-data:${SQLITE_APP_DIR}`] : []),
    ...(networks.length > 0 ? [`    networks:`, ...networks.map((network) => `      - ${network}`)] : []),
  ].join('\n');
};

const buildPostgresBlock = (): string =>
  [
    `  postgres:`,
    `    image: ${POSTGRES_IMAGE}`,
    `    restart: unless-stopped`,
    `    environment:`,
    `      POSTGRES_USER: ${DATABASE_USER}`,
    `      POSTGRES_PASSWORD: \${${POSTGRES_PASSWORD}:?set ${POSTGRES_PASSWORD} in .env}`,
    `    # The migrate step and the app wait for this, not for a started container: postgres needs a moment to accept logins.`,
    `    healthcheck:`,
    `      test: ["CMD-SHELL", "pg_isready -U ${DATABASE_USER}"]`,
    `      interval: 2s`,
    `      timeout: 5s`,
    `      retries: 30`,
    `    configs:`,
    `      - source: postgres-databases`,
    `        target: /docker-entrypoint-initdb.d/10-databases.sql`,
    `    volumes:`,
    `      - postgres-data:/var/lib/postgresql/data`,
    `    networks:`,
    `      - app-to-postgres`,
  ].join('\n');

const buildMongoBlock = (): string =>
  [
    `  mongo:`,
    `    image: ${MONGO_IMAGE}`,
    `    restart: unless-stopped`,
    `    environment:`,
    `      MONGO_INITDB_ROOT_USERNAME: ${DATABASE_USER}`,
    `      MONGO_INITDB_ROOT_PASSWORD: \${${MONGO_PASSWORD}:?set ${MONGO_PASSWORD} in .env}`,
    `    healthcheck:`,
    `      test: ["CMD", "mongosh", "--quiet", "--eval", "db.adminCommand('ping').ok"]`,
    `      interval: 2s`,
    `      timeout: 5s`,
    `      retries: 30`,
    `    volumes:`,
    `      - mongo-data:/data/db`,
    `    networks:`,
    `      - app-to-mongo`,
  ].join('\n');

// Prisma's deploy of one PostgreSQL database, built here: its Dockerfile.migrate copies the host's node_modules, whose engine only fits the host's OS.
const PRISMA_MIGRATE_INLINE = [
  `      dockerfile_inline: |`,
  `        FROM node:24-bookworm-slim`,
  `        WORKDIR /app`,
  `        RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*`,
  `        COPY package.json prisma.config.ts ./`,
  `        RUN npm install --omit=dev --no-audit --no-fund`,
  `        COPY prisma ./prisma`,
  `        COPY migrations ./migrations`,
  `        USER 65532`,
  `        CMD ["node_modules/.bin/prisma", "migrate", "deploy"]`,
];

// One migrate step per database: Prisma's deploy and the psql image from databases/<name>, the mongodb or sqlite image of the database plugin from the project root.
const buildMigrateBlock = (kind: 'postgres' | 'psql' | 'sqlite' | 'mongodb', database: string): string => {
  const wait = kind === 'sqlite' ? undefined : kind === 'mongodb' ? 'mongo' : 'postgres';
  const url =
    kind === 'postgres'
      ? `      DATABASE_URL: "${buildPostgresUrl(database)}"`
      : kind === 'psql'
        ? `      ${buildUrlKey(database)}: "${buildPostgresUrl(database)}"`
        : kind === 'mongodb'
          ? `      ${buildUrlKey(database)}: "${buildMongoUrl(database)}"`
          : undefined;
  return [
    `  migrate-${database}:`,
    `    build:`,
    ...(kind === 'postgres'
      ? [`      context: ../../databases/${database}`, ...PRISMA_MIGRATE_INLINE]
      : kind === 'psql'
        ? [`      context: ../../databases/${database}`, `      dockerfile: Dockerfile.migrate`]
        : [`      context: ../..`, `      dockerfile: ${kind === 'sqlite' ? 'prisma' : 'databases'}/${database}/Dockerfile.migrate`]),
    `    restart: "no"`,
    RUNTIME_USER,
    ...hardening,
    `    environment:`,
    // npm writes its cache and logs under HOME, and the root filesystem is read-only.
    `      HOME: /tmp`,
    ...(url ? [url] : []),
    ...(wait ? [`    depends_on:`, `      ${wait}:`, `        condition: service_healthy`, `    networks:`, `      - app-to-${wait}`] : []),
    ...(kind === 'sqlite' ? [`    volumes:`, `      - app-data:/app/data`] : []),
  ].join('\n');
};

// One migrate image per SQLite file of genara/sqlite, built from the project root: the sqlite3 shell over databases/<group>/migrations.
// The image makes /data owned by the runtime user, so the empty volume takes that owner when this container mounts it first.
const buildSqliteFileBlock = (group: string): string =>
  [
    `  migrate-${group}:`,
    `    build:`,
    `      context: ../..`,
    `      dockerfile: databases/${group}/Dockerfile.migrate`,
    `    restart: "no"`,
    RUNTIME_USER,
    ...hardening,
    `    volumes:`,
    `      - app-data:/data`,
  ].join('\n');

export function buildMonolithCompose(plan: MonolithPlan, checks: GuaranteeCheck[]): string {
  const hasPostgres = plan.postgres.length > 0;
  const hasMongo = plan.mongodb.length > 0;
  const hasSqlite = plan.sqlite.length > 0 || plan.sqliteFiles.length > 0;
  const services = [
    buildAppBlock(plan),
    ...(hasPostgres ? [buildPostgresBlock(), ...plan.postgres.map((database) => buildMigrateBlock(plan.psql.includes(database) ? 'psql' : 'postgres', database))] : []),
    ...(hasMongo ? [buildMongoBlock(), ...plan.mongodb.map((database) => buildMigrateBlock('mongodb', database))] : []),
    ...plan.sqlite.map((database) => buildMigrateBlock('sqlite', database)),
    ...plan.sqliteFiles.map((file) => buildSqliteFileBlock(file.name)),
  ];
  const networks = [...(hasMongo ? ['app-to-mongo'] : []), ...(hasPostgres ? ['app-to-postgres'] : [])];
  const volumes = [...(hasSqlite ? ['app-data'] : []), ...(hasMongo ? ['mongo-data'] : []), ...(hasPostgres ? ['postgres-data'] : [])];
  const init = plan.postgres.map((database) => `      CREATE DATABASE "${database}";`).join('\n');
  return `${composeHeader(checks)}
services:
${services.join('\n')}

networks:
${networks.map((network) => `  ${network}:`).join('\n') || '  {}'}
${volumes.length > 0 ? `\nvolumes:\n${volumes.map((volume) => `  ${volume}:`).join('\n')}\n` : ''}${
    hasPostgres ? `\n# The official image runs this once, on the first start of an empty volume.\nconfigs:\n  postgres-databases:\n    content: |\n${init}\n` : ''
  }`;
}

export const buildMonolithEnv = (plan: MonolithPlan): string =>
  envFile([
    ...plan.secrets.map((key) => `${key}=`),
    ...(plan.postgres.length > 0 ? [`${POSTGRES_PASSWORD}=`] : []),
    ...(plan.mongodb.length > 0 ? [`${MONGO_PASSWORD}=`] : []),
  ]);

const buildPersistenceNotes = (plan: MonolithPlan): string => {
  const notes: string[] = [];
  if (plan.postgres.length > 0) {
    notes.push(
      `- **PostgreSQL:** one \`postgres\` container, one database per spec database or group (${plan.postgres.join(', ')}), created on the first start of an empty volume. A database added later needs \`docker compose down -v\` or a manual \`CREATE DATABASE\`. one \`migrate-<database>\` container per database applies the SQL of \`databases/<name>/migrations\`, with \`prisma migrate deploy\` or the \`migrate.sh\` of io.genara.postgresql; the export ships the first migration (\`databases/<name>/migrations/0_init\`) and one per sync, so a fresh export needs no extra step. The password goes into the connection URL, so keep it free of \`@ : / ? #\`.`,
    );
  }
  if (plan.sqlite.length > 0) {
    notes.push(
      `- **SQLite:** the files live in the named volume \`app-data\`, mounted at \`/app/data\`; the app falls back to \`file:./data/<name>.db\`, so no URL is set. one \`migrate-<database>\` container per database applies \`prisma migrate deploy\` over the \`0_init\` migration the export ships, as for PostgreSQL.`,
    );
  }
  if (plan.sqliteFiles.length > 0) {
    notes.push(
      `- **SQLite:** the files live in the named volume \`app-data\`, mounted at \`/app/data\` in the app; ${plan.sqliteFiles.map((file) => `\`${file.name}.db\` holds ${file.members.join(', ')}`).join('; ')}. The URL of each file is set as \`<NAME>_DATABASE_URL\`. One \`migrate-<file>\` container per file (built from \`databases/<file>/Dockerfile.migrate\`) applies the SQL migrations of \`databases/<file>/migrations\` with the sqlite3 shell; the export ships \`0_init\`, and a migration that ran is noted in the file, so a second start applies nothing twice.`,
    );
  }
  if (plan.mongodb.length > 0) {
    notes.push(
      `- **MongoDB:** one \`mongo\` container (${plan.mongodb.join(', ')}). one \`migrate-<database>\` container per database runs \`databases/<name>/migrate.mjs\`, which sets collections, validators and indexes as \`collections.json\` says, so a fresh export needs no extra step. The password goes into the connection URL, so keep it free of \`@ : / ? #\`.`,
    );
  }
  return notes.length > 0 ? `\n## Databases\n\n${notes.join('\n')}\n` : '';
};

export const buildMonolithReadme = (graph: Graph, plan: MonolithPlan, checks: GuaranteeCheck[]): string => `# Compose backend — ${graph.project}

Generated for the NestJS monolith: ONE \`app\` service built from the \`Dockerfile\` in \`${plan.dir}\`,
plus a container per database kind. The services of the specification are modules inside \`app\`,
so there is no container, network or port per service. The app publishes port ${plan.port} on
\`127.0.0.1\` only.

One process has one environment: the variables of all services are merged into \`app\`, and two services
declaring the same variable with different values stop the export.

## Guarantees

${guaranteeTable(checks)}

${REFUSAL_EXPLANATION}

## Running it

\`\`\`sh
cp .env.example .env   # then fill it in
docker compose up --build
\`\`\`
${buildPersistenceNotes(plan)}`;
