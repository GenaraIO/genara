import type { Graph, Workload } from '@genara-io/plugin-sdk';

/**
 * The second deployment backend, and its systemic job is bigger than its practical one.
 *
 * The acceptance criterion in one sentence: a backend that cannot
 * deliver a guarantee REFUSES OR WARNS LOUDLY — it never degrades silently. And it names the
 * failure it is guarding against: "a compose output that ignores mutualAuth: true without comment
 * is worse than no compose output at all." That is the same class as a network policy silently
 * dropping traffic while everything reports healthy — just on the other side.
 *
 * So this file's centre is not the compose file. It is the guarantee table, and the decision of
 * what to do with each entry.
 */

export const COMPOSE_ROOT = 'deployment-config/compose';

export type Verdict = 'met' | 'degraded' | 'refused';

export type GuaranteeCheck = {
  guarantee: string;
  source: string;
  verdict: Verdict;
  note: string;
};

/**
 * Every guarantee the specification implies, and what compose can honestly do about it. `met` and
 * `degraded` both produce output; `refused` stops the export unless it is explicitly acknowledged.
 */
// A double-quoted YAML string; compose interpolates "$", so a literal one is written "$$".
// Matches every dollar sign and nothing else.
const composeLiteral = (value: string): string => JSON.stringify(value).replace(/\$/g, () => '$$');

export function guarantees(graph: Graph, acknowledged: boolean, sqlite: SqliteFile[] = []): GuaranteeCheck[] {
  // A call from outside, such as one of World, is none between two services.
  const hasEdges = graph.edges.some(({ external }) => external !== true);
  const unenforced =
    graph.databases.some((database) => database.services.length > 1 || database.services.some((member) => member.level === 'read')) || sqlite.some((file) => file.unenforced);
  const volumeOnly = graph.databases.length === 0 && sqlite.length > 0;
  const hasSecrets = graph.workloads.some((workload) => workload.secrets.length > 0);
  const hasExposed = graph.workloads.some((workload) => workload.exposed);

  const checks: GuaranteeCheck[] = [
    {
      guarantee: 'Service-to-service call',
      source: 'connections',
      verdict: hasEdges ? 'met' : 'met',
      note: 'One compose network per edge, so only the pairs the specification allows can reach each other.',
    },
    {
      guarantee: 'Relational database',
      source: 'capability:database',
      verdict: unenforced ? 'degraded' : 'met',
      note: volumeOnly
        ? `A named volume per SQLite file, no database server.${unenforced ? ' Every service that reaches a file can write it, so a read-only connection is not enforced here.' : ''}`
        : unenforced
          ? 'A container plus a named volume per database. Every service connected to one logs in as the same user, so a read-only connection is not enforced here.'
          : 'A container plus a named volume per database.',
    },
    {
      guarantee: 'Public route',
      source: 'graph root',
      verdict: hasExposed ? 'met' : 'met',
      note: 'A published port on the host. No gateway, so no identity-header stripping at the edge.',
    },
    {
      guarantee: 'Secret delivery',
      source: 'variables + variableServiceAssociations',
      verdict: hasSecrets ? 'degraded' : 'met',
      note: hasSecrets
        ? 'Names come from the specification, values from a local .env file. NOT equivalent: no central store, no rotation, no per-service read policy. The file sits on the developer machine in clear text.'
        : 'Nothing declared.',
    },
    {
      guarantee: 'Object storage',
      source: 'buckets + connections',
      verdict: 'met',
      note:
        graph.buckets.length > 0
          ? 'SeaweedFS with one access key per service; a connection from a service into a bucket tool gives that service Read, Write and List on it. Single node, no replication, unlike the platform\'s Rook store.'
          : 'No buckets.',
    },
    {
      guarantee: 'Mutual TLS between services',
      source: 'implied by every internal edge',
      verdict: hasEdges ? 'refused' : 'met',
      note: hasEdges
        ? 'No equivalent. Compose has no workload identity to build mutual authentication on, so every internal call would be unauthenticated plaintext while the specification says otherwise.'
        : 'No internal edges, so nothing to authenticate.',
    },
    {
      guarantee: 'Default deny',
      source: 'platform baseline',
      verdict: 'degraded',
      note: 'Compose networks are an allowlist BETWEEN SERVICES, which is close — but there is no policy layer, no port scoping and no egress control. Anything a container can route to, it can reach.',
    },
    {
      guarantee: 'Pod Security Standards',
      source: 'platform baseline',
      verdict: 'degraded',
      note: 'The closest available: a non-root user, dropped capabilities and a read-only root filesystem per service. Enforced by nothing — there is no admission controller to reject a container that omits them.',
    },
    {
      guarantee: 'Workload identity (SVID)',
      source: 'implied by every internal edge',
      verdict: hasEdges ? 'refused' : 'met',
      note: hasEdges
        ? 'No equivalent. There is no attestable identity, so "who is calling" cannot be answered at all — not weakly, not at all.'
        : 'No internal edges.',
    },
  ];

  return acknowledged ? acknowledgeRefusals(checks) : checks;
}

/** Turns every refused entry into a degraded one that says it was exported anyway. */
export const acknowledgeRefusals = (checks: GuaranteeCheck[]): GuaranteeCheck[] =>
  checks.map((check) =>
    check.verdict === 'refused'
      ? {
          ...check,
          verdict: 'degraded' as Verdict,
          note: `${check.note} EXPORTED ANYWAY: the caller acknowledged the downgrade explicitly.`,
        }
      : check,
  );

export const refusals = (checks: GuaranteeCheck[]): GuaranteeCheck[] =>
  checks.filter((check) => check.verdict === 'refused');

const envName = (name: string): string => name.toUpperCase().replace(/-/g, '_');
const passwordVar = (database: string): string => `${envName(database)}_DB_PASSWORD`;
export const MONGO_IMAGE = 'mongo:8.0';
export const POSTGRES_IMAGE = 'postgres:16';
// authSource=admin: the user is the root user MONGO_INITDB_ROOT_* creates in the admin database.
const mongoUrl = (database: string): string =>
  `mongodb://${database}:\${${passwordVar(database)}:?set it in .env}@${database}-db:27017/${database}?authSource=admin`;
const databaseUrl = (database: string): string =>
  `postgresql://${database}:\${${passwordVar(database)}:?set it in .env}@${database}-db:5432/${database}`;

export const OBJECT_STORE = 'object-store';
const OBJECT_STORE_IMAGE = 'chrislusf/seaweedfs:4.51';
const OBJECT_STORE_ADMIN = `${OBJECT_STORE}-admin`;
const secretKeyVar = (service: string): string => `${envName(service)}_OBJECT_STORE_SECRET_KEY`;
const storeNetwork = (service: string): string => `${service}-to-${OBJECT_STORE}`;
const bucketUsers = (graph: Graph): Workload[] => graph.workloads.filter((workload) => workload.buckets.length > 0);

/** The databases a plugin wrote a migrate step for, by name. */
export type Migrating = ReadonlySet<string>;

/** One SQLite file of genara/sqlite: its group name, the databases in it and the services that use any of them. */
export type SqliteFile = { name: string; members: string[]; services: string[]; unenforced: boolean };

// Runtime user of the migrate image of genara/sqlite: it owns /data, and the empty volume takes that owner on the first mount.
const SQLITE_USER = '65532:65532';
const SQLITE_DIR = '/app/data';
const sqliteUrlKey = (file: string): string => `${envName(file)}_DATABASE_URL`;

const serviceBlock = (workload: Workload & { dir?: string; grouped?: boolean }, graph: Graph, migrating: Migrating, files: SqliteFile[] = []): string => {
  const targets = [...new Set(graph.edges.filter((e) => e.from === workload.name).map((e) => e.to))].sort();
  const networks = [
    ...targets.map((target) => `${workload.name}-to-${target}`),
    ...graph.edges
      .filter((edge) => edge.to === workload.name)
      .map((edge) => `${edge.from}-to-${workload.name}`),
    ...workload.databases.map((use) => `${use.name}-db`),
    ...(workload.buckets.length > 0 ? [storeNetwork(workload.name)] : []),
  ];

  const lines = [
    `  ${workload.name}:`,
    `    build: ../..${(workload.dir ?? `services/${workload.name}`) === '' ? '' : `/${workload.dir ?? `services/${workload.name}`}`}`,
    `    restart: unless-stopped`,
    `    # The closest compose has to the platform's pod security baseline. Nothing enforces it —`,
    `    # there is no admission controller here to reject a service that leaves it out.`,
    // A service with a SQLite file runs as the owner of its volume.
    `    user: "${files.length > 0 ? SQLITE_USER : '1000:1000'}"`,
    `    read_only: true`,
    `    cap_drop: ["ALL"]`,
    `    security_opt: ["no-new-privileges:true"]`,
    `    tmpfs: ["/tmp"]`,
    `    environment:`,
    `      PORT: "${workload.port}"`,
    // The program of a workload listens on loopback without it, where no other container reaches it.
    ...(workload.grouped === true ? [`      HOST: "0.0.0.0"`] : []),
  ];

  for (const target of targets) {
    const port = graph.workloads.find((w) => w.name === target)?.port ?? 0;
    // http, not https: there is no workload identity here, so there is no certificate to present.
    // The URL says out loud what the guarantee table says in prose.
    lines.push(
      `      ${target.toUpperCase().replace(/-/g, '_')}_URL: "http://${target}:${port}"`,
    );
  }
  for (const key of workload.secrets) {
    lines.push(`      ${key}: \${${key}:?set ${key} in .env}`);
  }
  for (const [key, value] of Object.entries(workload.env)) {
    lines.push(`      ${key}: ${composeLiteral(value)}`);
  }
  // One key per engine when the service has one database of it, one per database otherwise — what genara/prisma and genara/mongoose read.
  // A group of genara/nestjs always gets the named key: genara/prisma writes one client per database there.
  const postgres = workload.databases.filter((use) => use.engine !== 'mongodb');
  const mongo = workload.databases.filter((use) => use.engine === 'mongodb');
  if (postgres.length === 1 && workload.grouped !== true) {
    lines.push(`      DATABASE_URL: "${databaseUrl(postgres[0]!.name)}"`);
  } else {
    for (const use of postgres) lines.push(`      ${envName(use.name)}_DATABASE_URL: "${databaseUrl(use.name)}"`);
  }
  if (mongo.length === 1) {
    lines.push(`      MONGODB_URI: "${mongoUrl(mongo[0]!.name)}"`);
  } else {
    for (const use of mongo) lines.push(`      ${envName(use.name)}_MONGODB_URI: "${mongoUrl(use.name)}"`);
  }
  for (const file of files) lines.push(`      ${sqliteUrlKey(file.name)}: "file:${SQLITE_DIR}/${file.name}.db"`);
  if (workload.buckets.length > 0) {
    lines.push(
      `      OBJECT_STORE_ENDPOINT: "http://${OBJECT_STORE}:8333"`,
      `      OBJECT_STORE_ACCESS_KEY: "${workload.name}"`,
      `      OBJECT_STORE_SECRET_KEY: \${${secretKeyVar(workload.name)}:?set ${secretKeyVar(workload.name)} in .env}`,
    );
    for (const use of workload.buckets) lines.push(`      ${envName(use.name)}_BUCKET: "${use.name}"`);
  }

  // Started only once the buckets exist and every database it uses has taken its migrations.
  const prerequisites = [
    ...(workload.buckets.length > 0 ? [`${OBJECT_STORE}-buckets`] : []),
    ...workload.databases.filter((use) => migrating.has(use.name)).map((use) => `${use.name}-migrate`),
    ...files.map((file) => `${file.name}-migrate`),
  ];
  if (prerequisites.length > 0) {
    lines.push(`    depends_on:`);
    for (const name of prerequisites.sort()) lines.push(`      ${name}:`, `        condition: service_completed_successfully`);
  }
  if (files.length > 0) {
    lines.push(`    volumes:`, ...files.map((file) => `      - ${file.name}-data:${SQLITE_DIR}`));
  }
  if (workload.exposed) {
    lines.push(`    ports:`, `      - "${workload.port}:${workload.port}"`);
  }
  if (networks.length > 0) {
    lines.push(`    networks:`);
    for (const network of [...new Set(networks)].sort()) lines.push(`      - ${network}`);
  }

  return lines.join('\n');
};

const mongoBlock = (database: string, migrating: Migrating): string =>
  [
    `  ${database}-db:`,
    `    image: ${MONGO_IMAGE}`,
    `    restart: unless-stopped`,
    `    environment:`,
    `      MONGO_INITDB_ROOT_USERNAME: ${database}`,
    `      MONGO_INITDB_ROOT_PASSWORD: \${${passwordVar(database)}:?set ${passwordVar(database)} in .env}`,
    `      MONGO_INITDB_DATABASE: ${database}`,
    ...(migrating.has(database)
      ? [
          `    healthcheck:`,
          `      test: ["CMD", "mongosh", "--quiet", "--eval", "db.adminCommand('ping').ok"]`,
          `      interval: 2s`,
          `      timeout: 5s`,
          `      retries: 30`,
        ]
      : []),
    `    volumes:`,
    `      - ${database}-data:/data/db`,
    `    networks:`,
    `      - ${database}-db`,
  ].join('\n');

const databaseBlock = (database: string, migrating: Migrating): string =>
  [
    `  ${database}-db:`,
    `    image: ${POSTGRES_IMAGE}`,
    `    restart: unless-stopped`,
    `    environment:`,
    `      POSTGRES_DB: ${database}`,
    `      POSTGRES_USER: ${database}`,
    `      POSTGRES_PASSWORD: \${${passwordVar(database)}:?set ${passwordVar(database)} in .env}`,
    ...(migrating.has(database)
      ? [
          `    # The migrate step waits for this, not for a started container: postgres needs a moment to accept logins.`,
          `    healthcheck:`,
          `      test: ["CMD-SHELL", "pg_isready -U ${database} -d ${database}"]`,
          `      interval: 2s`,
          `      timeout: 5s`,
          `      retries: 30`,
        ]
      : []),
    `    volumes:`,
    `      - ${database}-data:/var/lib/postgresql/data`,
    `    networks:`,
    `      - ${database}-db`,
  ].join('\n');

// Runs the generated migrate.mjs once: collections, validators and indexes as collections.json says.
const mongoMigrateBlock = (database: string): string =>
  [
    `  ${database}-migrate:`,
    `    build:`,
    `      context: ../../databases/${database}`,
    `      dockerfile_inline: |`,
    `        FROM node:24-bookworm-slim`,
    `        WORKDIR /app`,
    `        COPY package.json ./`,
    `        RUN npm install --omit=dev --no-audit --no-fund`,
    `        COPY migrate.mjs collections.json ./`,
    `        USER 1000`,
    `        CMD ["node", "migrate.mjs"]`,
    `    restart: "no"`,
    `    user: "1000:1000"`,
    `    read_only: true`,
    `    cap_drop: ["ALL"]`,
    `    security_opt: ["no-new-privileges:true"]`,
    `    tmpfs: ["/tmp"]`,
    `    environment:`,
    `      MONGODB_URI: "${mongoUrl(database)}"`,
    `    depends_on:`,
    `      ${database}-db:`,
    `        condition: service_healthy`,
    `    networks:`,
    `      - ${database}-db`,
  ].join('\n');

// Applies pending migrations once, then exits. Built here rather than from Dockerfile.migrate: that
// image copies the host's node_modules, whose Prisma schema engine only fits the host's OS.
const migrateBlock = (database: string): string =>
  [
    `  ${database}-migrate:`,
    `    build:`,
    `      context: ../../databases/${database}`,
    `      dockerfile_inline: |`,
    `        FROM node:24-bookworm-slim`,
    `        WORKDIR /app`,
    `        RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*`,
    `        COPY package.json prisma.config.ts ./`,
    `        RUN npm install --omit=dev --no-audit --no-fund`,
    `        COPY prisma ./prisma`,
    `        COPY migrations ./migrations`,
    `        USER 1000`,
    `        CMD ["node_modules/.bin/prisma", "migrate", "deploy"]`,
    `    restart: "no"`,
    `    user: "1000:1000"`,
    `    read_only: true`,
    `    cap_drop: ["ALL"]`,
    `    security_opt: ["no-new-privileges:true"]`,
    `    tmpfs: ["/tmp"]`,
    `    environment:`,
    `      DATABASE_URL: "${databaseUrl(database)}"`,
    `    depends_on:`,
    `      ${database}-db:`,
    `        condition: service_healthy`,
    `    networks:`,
    `      - ${database}-db`,
  ].join('\n');

// Alembic's migrate step: the image genara/alembic's Dockerfile.migrate builds, the one the cluster's job runs too.
const alembicMigrateBlock = (database: string): string =>
  [
    `  ${database}-migrate:`,
    `    build:`,
    `      context: ../../databases/${database}`,
    `      dockerfile: Dockerfile.migrate`,
    `    restart: "no"`,
    `    user: "1000:1000"`,
    `    read_only: true`,
    `    cap_drop: ["ALL"]`,
    `    security_opt: ["no-new-privileges:true"]`,
    `    tmpfs: ["/tmp"]`,
    `    environment:`,
    `      DATABASE_URL: "${databaseUrl(database)}"`,
    `    depends_on:`,
    `      ${database}-db:`,
    `        condition: service_healthy`,
    `    networks:`,
    `      - ${database}-db`,
  ].join('\n');

// The migrate step of genara/postgresql: its image, built from the folder of the database, applies the SQL with psql.
const psqlMigrateBlock = (database: string): string =>
  [
    `  ${database}-migrate:`,
    `    build:`,
    `      context: ../../databases/${database}`,
    `      dockerfile: Dockerfile.migrate`,
    `    restart: "no"`,
    `    read_only: true`,
    `    cap_drop: ["ALL"]`,
    `    security_opt: ["no-new-privileges:true"]`,
    `    tmpfs: ["/tmp"]`,
    `    environment:`,
    `      ${envName(database)}_DATABASE_URL: "${databaseUrl(database)}"`,
    `    depends_on:`,
    `      ${database}-db:`,
    `        condition: service_healthy`,
    `    networks:`,
    `      - ${database}-db`,
  ].join('\n');

// goose's migrate step: the unit's own Dockerfile builds a static runner with the migrations inside, run as user 65532.
const gooseMigrateBlock = (database: string): string =>
  [
    `  ${database}-migrate:`,
    `    build:`,
    `      context: ../../databases/${database}`,
    `      dockerfile: Dockerfile.migrate`,
    `    restart: "no"`,
    `    read_only: true`,
    `    cap_drop: ["ALL"]`,
    `    security_opt: ["no-new-privileges:true"]`,
    `    environment:`,
    `      DATABASE_URL: "${databaseUrl(database)}"`,
    `      # No TLS on the compose network; everywhere else the runner verifies the database certificate.`,
    `      PGSSLMODE: "disable"`,
    `    depends_on:`,
    `      ${database}-db:`,
    `        condition: service_healthy`,
    `    networks:`,
    `      - ${database}-db`,
  ].join('\n');

/** The migrate step of a database: by engine, then by the plugin that wrote its migrations. */
const pickMigrateBlock = (database: { name: string; engine?: string }, runners: Runners): string => {
  if (database.engine === 'mongodb') return mongoMigrateBlock(database.name);
  if (runners.alembic.has(database.name)) return alembicMigrateBlock(database.name);
  if (runners.goose.has(database.name)) return gooseMigrateBlock(database.name);
  if (runners.psql.has(database.name)) return psqlMigrateBlock(database.name);
  return migrateBlock(database.name);
};

// No service holds a key: nobody could reach the store, so it is not rendered.
const objectStoreBlocks = (graph: Graph): string[] => {
  const users = bucketUsers(graph);
  if (users.length === 0) return [];
  const buckets = graph.buckets.map((bucket) => bucket.name).sort();
  const shell = `weed shell -master=${OBJECT_STORE}:9333`;
  return [
    [
      `  ${OBJECT_STORE}:`,
      `    image: ${OBJECT_STORE_IMAGE}`,
      `    restart: unless-stopped`,
      `    # Advertise the service name: the address of the first network is unreachable from the other ones.`,
      `    command: ["server", "-ip=${OBJECT_STORE}", "-ip.bind=0.0.0.0", "-s3", "-s3.config=/etc/seaweedfs/s3.json", "-dir=/data"]`,
      `    configs:`,
      `      - source: ${OBJECT_STORE}-identities`,
      `        target: /etc/seaweedfs/s3.json`,
      `    volumes:`,
      `      - ${OBJECT_STORE}-data:/data`,
      `    networks:`,
      ...[OBJECT_STORE_ADMIN, ...users.map((user) => storeNetwork(user.name))].sort().map((network) => `      - ${network}`),
    ].join('\n'),
    [
      `  ${OBJECT_STORE}-buckets:`,
      `    image: ${OBJECT_STORE_IMAGE}`,
      `    restart: on-failure`,
      `    depends_on: [${OBJECT_STORE}]`,
      `    # Creates the buckets once; s3.bucket.create fails on an existing bucket, hence the exact-name check.`,
      `    entrypoint: ["sh", "-c"]`,
      `    command:`,
      `      - |`,
      `        until echo "s3.bucket.list" | ${shell} >/dev/null 2>&1; do sleep 1; done`,
      `        existing=$$(echo "s3.bucket.list" | ${shell} | awk '{print $$1}')`,
      `        for bucket in ${buckets.join(' ')}; do`,
      `          echo "$$existing" | grep -qx "$$bucket" || echo "s3.bucket.create -name $$bucket" | ${shell}`,
      `        done`,
      `    networks:`,
      `      - ${OBJECT_STORE_ADMIN}`,
    ].join('\n'),
  ];
};

const ACTIONS = { read: ['Read', 'List'], readwrite: ['Read', 'Write', 'List'] } as const;

const objectStoreConfig = (graph: Graph): string => {
  const users = bucketUsers(graph);
  if (users.length === 0) return '';
  const identities = users.map((user) => ({
    name: user.name,
    credentials: [{ accessKey: user.name, secretKey: `\${${secretKeyVar(user.name)}:?set ${secretKeyVar(user.name)} in .env}` }],
    actions: user.buckets.flatMap((use) => ACTIONS[use.level].map((action) => `${action}:${use.name}`)),
  }));
  const json = JSON.stringify({ identities }, null, 2).split('\n').map((line) => `      ${line}`).join('\n');
  return `\n# Access keys and bucket rights for the object store, one identity per service.\nconfigs:\n  ${OBJECT_STORE}-identities:\n    content: |\n${json}\n`;
};

/** The comment block that lists every guarantee compose does not fully deliver. */
export const composeHeader = (checks: GuaranteeCheck[]): string => {
  const downgrades = checks.filter((check) => check.verdict !== 'met');
  return `# Generated from the project specification. Local development and small deployments.
#
# READ THIS FIRST. This backend does NOT deliver everything the specification asks for. What it
# cannot deliver is listed here and in README.md, per guarantee, with what is missing:
#
${downgrades.map((check) => `#   - ${check.guarantee} (${check.verdict}): ${check.note.split('.')[0]}.`).join('\n')}
#
# The list is part of the output on purpose. A compose file that quietly ignored those guarantees
# would be worse than no compose file, because it would look finished.
`;
};

/** The databases a migration plugin other than Prisma migrates; each is also in `migrating`. */
export type Runners = { alembic: Migrating; goose: Migrating; psql: Migrating };
const NO_RUNNERS: Runners = { alembic: new Set(), goose: new Set(), psql: new Set() };

/** The migrate step of one SQLite file: built from the project root, the sqlite3 shell over databases/<file>/migrations. */
const sqliteMigrateBlock = (file: string): string =>
  [
    `  ${file}-migrate:`,
    `    build:`,
    `      context: ../..`,
    `      dockerfile: databases/${file}/Dockerfile.migrate`,
    `    restart: "no"`,
    `    user: "${SQLITE_USER}"`,
    `    read_only: true`,
    `    cap_drop: ["ALL"]`,
    `    security_opt: ["no-new-privileges:true"]`,
    `    tmpfs: ["/tmp"]`,
    `    volumes:`,
    `      - ${file}-data:/data`,
  ].join('\n');

export function composeFile(graph: Graph, checks: GuaranteeCheck[], migrating: Migrating = new Set(), runners: Runners = NO_RUNNERS, sqlite: SqliteFile[] = []): string {
  const networks = new Set<string>();
  for (const edge of graph.edges) networks.add(`${edge.from}-to-${edge.to}`);
  for (const database of graph.databases) networks.add(`${database.name}-db`);
  const storeUsers = bucketUsers(graph);
  if (storeUsers.length > 0) networks.add(OBJECT_STORE_ADMIN);
  for (const user of storeUsers) networks.add(storeNetwork(user.name));

  const volumes = [...graph.databases.map((database) => `${database.name}-data`), ...sqlite.map((file) => `${file.name}-data`), ...(storeUsers.length > 0 ? [`${OBJECT_STORE}-data`] : [])];

  return `${composeHeader(checks)}
services:
${[
  ...graph.workloads.map((workload) => serviceBlock(workload, graph, migrating, sqlite.filter((file) => file.services.includes(workload.name)))),
  ...graph.databases.map((database) => (database.engine === 'mongodb' ? mongoBlock : databaseBlock)(database.name, migrating)),
  ...graph.databases
    .filter((database) => migrating.has(database.name))
    .map((database) => pickMigrateBlock(database, runners)),
  ...sqlite.map((file) => sqliteMigrateBlock(file.name)),
  ...objectStoreBlocks(graph),
].join('\n')}

# One network per allowed edge, not one shared network. A single network would let every service
# reach every other one, which is the opposite of what the specification says — and it is the kind
# of difference nobody notices, because everything works.
networks:
${[...networks].sort().map((network) => `  ${network}:`).join('\n') || '  {}'}
${volumes.length > 0 ? `\nvolumes:\n${volumes.sort().map((volume) => `  ${volume}:`).join('\n')}\n` : ''}${objectStoreConfig(graph)}`;
}

/** The .env.example text around the given KEY= lines. */
export const envFile = (entries: string[]): string => `# Copy to .env and fill in. Every variable is referenced as \${NAME:?...} in the compose file,
# so a missing one stops the stack with a message naming it — rather than starting a service that
# fails later for a reason that points elsewhere.
#
# This file is the DEGRADED form of secret delivery. On the platform backend these values live in a
# secret store with per-service read policies and rotation; here they sit on your machine in clear
# text. That difference is why "Secret delivery" is listed as degraded, not met.
${entries.sort().join('\n')}${entries.length > 0 ? '\n' : ''}`;

export const envExample = (graph: Graph): string => {
  const entries: string[] = [];
  for (const workload of graph.workloads) {
    for (const key of workload.secrets) entries.push(`${key}=`);
  }
  for (const database of graph.databases) entries.push(`${passwordVar(database.name)}=`);
  for (const user of bucketUsers(graph)) entries.push(`${secretKeyVar(user.name)}=`);

  return envFile(entries);
};

const POSTGRES_NOTE = `
A PostgreSQL database runs \`prisma migrate deploy\` over \`databases/<name>/migrations\`, the SQL of
genara/postgresql. The export already wrote the first migration, so a fresh export needs no extra step.
`;

const PSQL_NOTE = `
A PostgreSQL database with a \`migrate.sh\` applies \`databases/<name>/migrations\` with psql; a migration
that ran is noted in \`_genara_migrations\`. The export already wrote the first one.
`;

const MONGO_NOTE = `
A MongoDB database runs \`databases/<name>/migrate.mjs\`: it creates the collections and sets their
validators and indexes as \`collections.json\` says, so a fresh export needs no extra step.
`;

const ALEMBIC_NOTE = `
A PostgreSQL database with an \`alembic.ini\` runs \`alembic upgrade head\` over \`databases/<name>/migrations\`. A
fresh export has no migration yet: create the first one with \`alembic revision --autogenerate -m init\` in each
such database folder and commit \`migrations/versions/\` (see \`databases/<name>/README.md\`).
`;

const GOOSE_NOTE = `
A PostgreSQL database with a \`go.mod\` runs \`goose up\` over \`databases/<name>/migrations\` with the runner its
\`Dockerfile.migrate\` builds. The export already wrote the first migration, so a fresh export needs no extra step.
`;

const migrationNote = (graph: Graph, migrating: Migrating, runners: Runners): string => {
  if (migrating.size === 0) return '';
  const migrated = graph.databases.filter((database) => migrating.has(database.name));
  const viaPrisma = migrated.filter((database) => !runners.alembic.has(database.name) && !runners.goose.has(database.name) && !runners.psql.has(database.name));
  const engines = new Set(viaPrisma.map((database) => database.engine));
  return `
Each database takes its migrations first (\`<name>-migrate\`); the services that use it start only after
that step exited successfully. The step installs its own tools inside the container, so it runs the
same on macOS, Windows and Linux.
${engines.has('mongodb') ? MONGO_NOTE : ''}${[...engines].some((engine) => engine !== 'mongodb') ? POSTGRES_NOTE : ''}${migrated.some((database) => runners.alembic.has(database.name)) ? ALEMBIC_NOTE : ''}${migrated.some((database) => runners.goose.has(database.name)) ? GOOSE_NOTE : ''}${migrated.some((database) => runners.psql.has(database.name)) ? PSQL_NOTE : ''}`;
};

/** The guarantee table of the README. */
export const guaranteeTable = (checks: GuaranteeCheck[]): string => `| Guarantee | From | Verdict | What that means here |
| --- | --- | --- | --- |
${checks
  .map(
    (check) =>
      `| ${check.guarantee} | \`${check.source}\` | **${check.verdict}** | ${check.note} |`,
  )
  .join('\n')}`;

/** The README section on why a refused guarantee stops the export. */
export const REFUSAL_EXPLANATION = `## Why refusals stop the export

A guarantee marked **refused** has no compose equivalent at all — not a weaker version, none. The
export stops rather than producing a file that reads as complete. To get output anyway, the
downgrade has to be acknowledged explicitly, and every acknowledged entry says so in its own row
above and in the header of the compose file.

That is the whole point: the difference between this backend and the platform one has to be
visible in the artifact, not in somebody's memory.`;

const sqliteNote = (sqlite: SqliteFile[]): string =>
  sqlite.length === 0
    ? ''
    : `
## SQLite

${sqlite.map((file) => `- \`${file.name}.db\` holds ${file.members.join(', ')}; used by ${file.services.join(', ') || 'no service'}.`).join('\n')}

Each file is in its own named volume (\`<file>-data\`), mounted at \`${SQLITE_DIR}\` in the services that use it, which run as the owner of
the volume. Before they start, \`<file>-migrate\` (built from \`databases/<file>/Dockerfile.migrate\`) applies the SQL migrations of
\`databases/<file>/migrations\` with the sqlite3 shell; the export ships \`0_init\`, and a migration that ran is noted in the file. The URL of
a file is set as \`<FILE>_DATABASE_URL\`.
`;

export const readme = (graph: Graph, checks: GuaranteeCheck[], migrating: Migrating = new Set(), runners: Runners = NO_RUNNERS, sqlite: SqliteFile[] = []): string => `# Compose backend — ${graph.project}

Generated. Local development and small deployments, and a deliberate check on the specification:
every field has to survive the question "can compose deliver this, or refuse it for a reason?" A
field that can do neither is leaking deployment detail into the model.

## Guarantees

${guaranteeTable(checks)}

${REFUSAL_EXPLANATION}

## Running it

\`\`\`sh
cp .env.example .env   # then fill it in
docker compose up --build
\`\`\`
${migrationNote(graph, migrating, runners)}${sqliteNote(sqlite)}`;
