import { buildGraph, definePlugin, selectTools, type Graph, type ToolEdge, type ToolRef } from '@genara-io/plugin-sdk';
import { writeClients } from './client.js';

export const PLUGIN_ID = 'genara/pgvector';
export const CHART_ROOT = 'deployment-config/app';
export const TOOLS_TEMPLATE = `${CHART_ROOT}/templates/tools-pgvector.yaml`;
export const SQL_DIR = 'deployment-config/tools';
export const initSqlPath = (tool: string): string => `${SQL_DIR}/${tool}.pgvector.sql`;
export const DEFAULT_IMAGE = 'pgvector/pgvector:0.8.7-pg18';
export const DEFAULT_STORAGE = '10Gi';
export const DEFAULT_MEMORY = '1Gi';
// pgvector can index at most this many dimensions per type; storing more is possible but not what this plugin sets up.
export const INDEX_LIMITS = { vector: 2000, halfvec: 4000 } as const;

// An image reference: a repository path, a colon and a tag; no digest and no bare name, so the tag is always fixed.
const IMAGE = /^[a-z0-9][a-z0-9./_-]*:[A-Za-z0-9._-]+$/;
// A Kubernetes storage quantity: a positive whole number and a binary unit.
const STORAGE = /^[1-9][0-9]*(Mi|Gi|Ti)$/;

/** The container ports of the tool, by the endpoint key the manifest declares. */
export const PORTS = { sql: 5432 } as const;
type EndpointKey = keyof typeof PORTS;
const isEndpointKey = (key: string): key is EndpointKey => key in PORTS;

const VECTOR_TYPES = ['vector', 'halfvec'] as const;
const METRICS = ['cosine', 'l2', 'ip', 'l1'] as const;
const INDEXES = ['hnsw', 'ivfflat', 'none'] as const;
type VectorType = (typeof VECTOR_TYPES)[number];
type Metric = (typeof METRICS)[number];
type IndexMethod = (typeof INDEXES)[number];

export type ToolSettings = {
  image: string;
  storage: string;
  memory: string;
  dimension: number;
  vectorType: VectorType;
  metric: Metric;
  index: IndexMethod;
  hnswM: number;
  hnswEfConstruction: number;
  ivfLists: number;
};

const text = (value: unknown, fallback: string): string => (typeof value === 'string' ? value : fallback);
const whole = (value: unknown, fallback: number): number => (typeof value === 'number' ? value : fallback);

function oneOf<T extends string>(key: string, value: string, allowed: readonly T[]): T {
  const found = allowed.find((candidate) => candidate === value);
  if (found === undefined) throw new Error(`${key} ${JSON.stringify(value)} — one of ${allowed.join(', ')}`);
  return found;
}

/** The project-wide options; a bad value, or a dimension the chosen index cannot hold, stops the render instead of reaching a cluster. */
export function settingsOf(options: Record<string, unknown>): ToolSettings {
  const image = text(options.image, DEFAULT_IMAGE);
  const storage = text(options.storage, DEFAULT_STORAGE);
  const memory = text(options.memory, DEFAULT_MEMORY);
  const vectorType = oneOf('vectorType', text(options.vectorType, 'vector'), VECTOR_TYPES);
  const metric = oneOf('metric', text(options.metric, 'cosine'), METRICS);
  const index = oneOf('index', text(options.index, 'hnsw'), INDEXES);
  const dimension = whole(options.dimension, 1536);
  const hnswM = whole(options.hnswM, 16);
  const hnswEfConstruction = whole(options.hnswEfConstruction, 64);
  const ivfLists = whole(options.ivfLists, 100);
  if (!IMAGE.test(image)) throw new Error(`image ${JSON.stringify(image)} — a repository and a fixed tag such as ${DEFAULT_IMAGE}`);
  if (!STORAGE.test(storage)) throw new Error(`storage ${JSON.stringify(storage)} — a quantity such as ${DEFAULT_STORAGE}`);
  if (!STORAGE.test(memory)) throw new Error(`memory ${JSON.stringify(memory)} — a quantity such as ${DEFAULT_MEMORY}`);
  if (!Number.isInteger(dimension) || dimension < 1) throw new Error(`dimension ${dimension} — a whole number of at least 1`);
  if (index !== 'none' && dimension > INDEX_LIMITS[vectorType]) {
    throw new Error(`dimension ${dimension} — ${vectorType} can index at most ${INDEX_LIMITS[vectorType]} dimensions; use halfvec, fewer dimensions or index none`);
  }
  if (index === 'ivfflat' && metric === 'l1') throw new Error('metric "l1" — ivfflat has no L1 operator class; use hnsw, another metric or index none');
  if (index === 'hnsw' && hnswEfConstruction < hnswM * 2) throw new Error(`hnswEfConstruction ${hnswEfConstruction} — at least twice hnswM (${hnswM * 2})`);
  return { image, storage, memory, dimension, vectorType, metric, index, hnswM, hnswEfConstruction, ivfLists };
}

/** The operator class pgvector names for a type and a metric, e.g. halfvec_cosine_ops. */
export const operatorClassOf = (vectorType: VectorType, metric: Metric): string => `${vectorType}_${metric}_ops`;

/** The SQL the image runs once on the first start of an empty volume. */
export function initSql(settings: ToolSettings): string {
  const column = `${settings.vectorType}(${settings.dimension})`;
  const lines = [
    'CREATE EXTENSION IF NOT EXISTS vector;',
    `CREATE TABLE IF NOT EXISTS items (`,
    `  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),`,
    `  embedding ${column} NOT NULL,`,
    `  payload jsonb NOT NULL DEFAULT '{}'`,
    `);`,
  ];
  const ops = operatorClassOf(settings.vectorType, settings.metric);
  if (settings.index === 'hnsw') {
    lines.push(`CREATE INDEX IF NOT EXISTS items_embedding_idx ON items USING hnsw (embedding ${ops}) WITH (m = ${settings.hnswM}, ef_construction = ${settings.hnswEfConstruction});`);
  } else if (settings.index === 'ivfflat') {
    lines.push(`CREATE INDEX IF NOT EXISTS items_embedding_idx ON items USING ivfflat (embedding ${ops}) WITH (lists = ${settings.ivfLists});`);
  }
  return lines.join('\n');
}

const portsOf = (edge: ToolEdge): number[] => {
  if (edge.endpointKey === undefined) return Object.values(PORTS);
  if (!isEndpointKey(edge.endpointKey)) throw new Error(`${edge.from} -> ${edge.to}: pgvector has no endpoint "${edge.endpointKey}" — use sql`);
  return [PORTS[edge.endpointKey]];
};

// The tool has one port, so a set is all the ordering there is.
const uniquePorts = (ports: number[]): number[] => [...new Set(ports)];

const portLines = (ports: number[], indent: string): string =>
  ports.map((port) => `${indent}- { port: ${JSON.stringify(String(port))}, protocol: TCP }`).join('\n');

// Orders [name, value] pairs by name, so a render never depends on the order the arrows were drawn in.
const byName = ([left]: [string, unknown], [right]: [string, unknown]): number => left.localeCompare(right);

/** What the arrows say about this tool: who may reach which of its ports, and which services it may call. */
function policyYaml(tool: ToolRef, graph: Graph): string {
  const bySource = new Map<string, { kind: ToolEdge['fromKind']; ports: number[] }>();
  for (const edge of graph.toolEdges.filter((candidate) => candidate.to === tool.name)) {
    const known = bySource.get(edge.from) ?? { kind: edge.fromKind, ports: [] };
    known.ports.push(...portsOf(edge));
    bySource.set(edge.from, known);
  }
  const ingress = [...bySource.entries()]
    .sort(byName)
    .map(([from, { kind, ports }]) => {
      const source =
        kind === 'actor'
          ? '    - fromEntities:\n        - ingress\n        - world'
          : `    - fromEndpoints:\n        - matchLabels:\n            app: ${from}`;
      return `${source}\n      toPorts:\n        - ports:\n${portLines(uniquePorts(ports), '            ')}`;
    });

  const byTarget = new Map<string, number>();
  for (const edge of graph.toolEdges.filter((candidate) => candidate.from === tool.name)) {
    const service = edge.toKind === 'service' ? graph.workloads.find((workload) => workload.name === edge.to) : undefined;
    byTarget.set(edge.to, service?.port ?? PORTS.sql);
  }
  const egress = [...byTarget.entries()]
    .sort(byName)
    .map(
      ([to, port]) =>
        `    - toEndpoints:\n        - matchLabels:\n            app: ${to}\n      toPorts:\n        - ports:\n            - { port: ${JSON.stringify(String(port))}, protocol: TCP }`,
    );

  if (ingress.length === 0 && egress.length === 0) return '';
  return `---
# Additive to the platform policies: exactly the arrows drawn for ${tool.name}.
apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: ${tool.name}-arrows
  namespace: {{ .Values.namespace }}
spec:
  endpointSelector:
    matchLabels:
      app: ${tool.name}
${ingress.length > 0 ? `  ingress:\n${ingress.join('\n')}\n` : ''}${egress.length > 0 ? `  egress:\n${egress.join('\n')}\n` : ''}`;
}

/** One tool: an identity, the init script, a Service, a StatefulSet with one volume and the policy its arrows ask for. */
export function toolYaml(tool: ToolRef, settings: ToolSettings, graph: Graph): string {
  const indentedSql = initSql(settings).split('\n').map((line) => `    ${line}`).join('\n');
  return `# ── ${tool.name}: pgvector (${PLUGIN_ID}) ─────────────────────────────────────────────
apiVersion: v1
kind: ServiceAccount
metadata:
  name: ${tool.name}
  namespace: {{ .Values.namespace }}
automountServiceAccountToken: false
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: ${tool.name}-init
  namespace: {{ .Values.namespace }}
data:
  10-vector.sql: |
${indentedSql}
---
apiVersion: v1
kind: Service
metadata:
  name: ${tool.name}
  namespace: {{ .Values.namespace }}
spec:
  selector:
    app: ${tool.name}
  ports:
    - { name: sql, port: ${PORTS.sql}, targetPort: sql, protocol: TCP }
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: ${tool.name}
  namespace: {{ .Values.namespace }}
spec:
  serviceName: ${tool.name}
  replicas: 1
  selector:
    matchLabels:
      app: ${tool.name}
  template:
    metadata:
      labels:
        app: ${tool.name}
    spec:
      serviceAccountName: ${tool.name}
      securityContext:
        runAsNonRoot: true
        runAsUser: 999
        runAsGroup: 999
        fsGroup: 999
        seccompProfile:
          type: RuntimeDefault
      volumes:
        - name: init
          configMap:
            name: ${tool.name}-init
      containers:
        - name: ${tool.name}
          image: ${settings.image}
          securityContext:
            allowPrivilegeEscalation: false
            capabilities:
              drop: [ALL]
          env:
            # The superuser password comes from a Secret the platform creates; none is written into the chart.
            - name: POSTGRES_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: ${tool.name}-credentials
                  key: password
          ports:
            - { name: sql, containerPort: ${PORTS.sql} }
          resources:
            requests: { cpu: 250m, memory: ${settings.memory} }
            limits: { memory: ${settings.memory} }
          readinessProbe:
            exec:
              command: ["pg_isready", "-U", "postgres"]
            periodSeconds: 5
          volumeMounts:
            - { name: data, mountPath: /var/lib/postgresql, subPath: data }
            - { name: init, mountPath: /docker-entrypoint-initdb.d, readOnly: true }
  volumeClaimTemplates:
    - metadata:
        name: data
      spec:
        accessModes: [ReadWriteOnce]
        resources:
          requests:
            storage: ${settings.storage}
${policyYaml(tool, graph)}`;
}

export const TOOLS_YAML = (tools: ToolRef[], settings: ToolSettings, graph: Graph): string =>
  `# Written by ${PLUGIN_ID} for the tools it is installed on; one block per tool.\n${tools.map((tool) => toolYaml(tool, settings, graph)).join('---\n')}`;

export const CHECKLIST_ENTRY = `
## pgvector (${PLUGIN_ID})

- [ ] Create the Secret \`<tool>-credentials\` with the key \`password\` in the project namespace before the first sync: it is the superuser password. The chart writes none.
- [ ] The init script runs once, on the first start of an empty volume. A change of dimension, type, metric or index later needs a migration of your own, or a new volume.
- [ ] The container runs as uid 999 with every capability dropped and the volume's group set to 999. The image's own entrypoint supports this, but it is not measured on a cluster yet.
- [ ] A query has to use the operator of the chosen metric (<=> cosine, <-> L2, <#> inner product, <+> L1) to hit the index.
`;

export default definePlugin({
  async apply(ctx) {
    const tools = selectTools(ctx.specData, PLUGIN_ID);
    if (tools.length === 0) {
      ctx.log('info', 'no tool is chosen for pgvector — nothing to render');
      return;
    }
    const graph = buildGraph(ctx);
    const settings = settingsOf(ctx.config.options);
    await ctx.workspace.write(TOOLS_TEMPLATE, TOOLS_YAML(tools, settings, graph));
    // The same script as a plain file: tools that run beside this plugin read it instead of rebuilding it.
    for (const tool of tools) await ctx.workspace.write(initSqlPath(tool.name), `${initSql(settings)}\n`);
    for (const tool of tools) ctx.log('info', `${tool.name}: pgvector ${settings.image}, ${settings.vectorType}(${settings.dimension}), ${settings.index}, volume ${settings.storage}`);

    const checklistPath = `${CHART_ROOT}/GENESIS-CHECKLISTE.md`;
    const checklist = await ctx.workspace.read(checklistPath);
    if (checklist !== null && !checklist.includes(`## pgvector (${PLUGIN_ID})`)) {
      await ctx.workspace.write(checklistPath, checklist + CHECKLIST_ENTRY);
    }

    if (ctx.plugins.has('genara/nestjs')) await writeClients(ctx);
  },
});
