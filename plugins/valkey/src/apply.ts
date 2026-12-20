import { buildGraph, definePlugin, selectTools, type Graph, type ToolEdge, type ToolRef } from '@genara-io/plugin-sdk';
import { writeClients } from './client.js';

export const PLUGIN_ID = 'genara/valkey';
export const CHART_ROOT = 'deployment-config/app';
export const TOOLS_TEMPLATE = `${CHART_ROOT}/templates/tools-valkey.yaml`;
export const DEFAULT_IMAGE = 'valkey/valkey:9.1.4-alpine@sha256:56729e68bdda139cbd3f6a2538683dc3523325fc5711ea1a379938f1b37893f0';
export const DEFAULT_STORAGE = '5Gi';
export const DEFAULT_MEMORY = '256Mi';
// The user and group the upstream alpine image creates (measured on 9.1.4-alpine): it owns /data.
export const RUN_AS = { user: 999, group: 1000 } as const;

// An image reference: a repository path, a colon and a tag, optionally followed by @sha256 and 64 hex digits.
const IMAGE = /^[a-z0-9][a-z0-9./_-]*:[A-Za-z0-9._-]+(@sha256:[0-9a-f]{64})?$/;
// A Kubernetes storage or memory quantity: a positive whole number and a binary unit.
const QUANTITY = /^[1-9][0-9]*(Mi|Gi|Ti)$/;

/** The container ports of the tool, by the endpoint key the manifest declares. */
export const PORTS = { resp: 6379 } as const;
type EndpointKey = keyof typeof PORTS;
const isEndpointKey = (key: string): key is EndpointKey => key in PORTS;

export type ToolSettings = { image: string; storage: string; memory: string; persistence: boolean };

const text = (value: unknown, fallback: string): string => (typeof value === 'string' ? value : fallback);

/** The project-wide options; a bad value stops the render instead of reaching a cluster. */
export function settingsOf(options: Record<string, unknown>): ToolSettings {
  const image = text(options.image, DEFAULT_IMAGE);
  const storage = text(options.storage, DEFAULT_STORAGE);
  const memory = text(options.memory, DEFAULT_MEMORY);
  if (!IMAGE.test(image)) throw new Error(`image ${JSON.stringify(image)} — a repository and a fixed tag such as valkey/valkey:9.1.4-alpine, optionally with @sha256:<digest>`);
  if (!QUANTITY.test(storage)) throw new Error(`storage ${JSON.stringify(storage)} — a quantity such as ${DEFAULT_STORAGE}`);
  if (!QUANTITY.test(memory)) throw new Error(`memory ${JSON.stringify(memory)} — a quantity such as ${DEFAULT_MEMORY}`);
  return { image, storage, memory, persistence: options.persistence !== false };
}

const portsOf = (edge: ToolEdge): number[] => {
  if (edge.endpointKey === undefined) return Object.values(PORTS);
  if (!isEndpointKey(edge.endpointKey)) throw new Error(`${edge.from} -> ${edge.to}: Valkey has no endpoint "${edge.endpointKey}" — use resp`);
  return [PORTS[edge.endpointKey]];
};

const sortedUnique = (ports: number[]): number[] => [...new Set(ports)].sort((left, right) => left - right);

const portLines = (ports: number[], indent: string): string =>
  ports.map((port) => `${indent}- { port: ${JSON.stringify(String(port))}, protocol: TCP }`).join('\n');

/** What the arrows say about this tool: who may reach its port, and which services it may call (none: Valkey calls nothing). */
function policyYaml(tool: ToolRef, graph: Graph): string {
  const bySource = new Map<string, { kind: ToolEdge['fromKind']; ports: number[] }>();
  for (const edge of graph.toolEdges.filter((candidate) => candidate.to === tool.name)) {
    const known = bySource.get(edge.from) ?? { kind: edge.fromKind, ports: [] };
    known.ports.push(...portsOf(edge));
    bySource.set(edge.from, known);
  }
  const ingress = [...bySource.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([from, { kind, ports }]) => {
      const source =
        kind === 'actor'
          ? '    - fromEntities:\n        - ingress\n        - world'
          : `    - fromEndpoints:\n        - matchLabels:\n            app: ${from}`;
      return `${source}\n      toPorts:\n        - ports:\n${portLines(sortedUnique(ports), '            ')}`;
    });
  if (ingress.length === 0) return '';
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
  ingress:
${ingress.join('\n')}
`;
}

export const aclScriptPath = (tool: string): string => `deployment-config/tools/${tool}.valkey.acl.sh`;
export const ACL_FILE = '/acl/users.acl';
// The user for the readiness probe: it may only PING, so it needs no secret.
export const PROBE_USER = 'probe';

const startCommand = (settings: ToolSettings): string =>
  `["valkey-server", "--aclfile", "${ACL_FILE}", "--appendonly", "${settings.persistence ? 'yes' : 'no'}", "--save", ""]`;

/** The services an arrow connects to this tool, each of which gets its own ACL user; an actor has no client of its own. */
export const clientsOf = (tool: ToolRef, graph: Graph): string[] =>
  [...new Set(graph.toolEdges.filter((edge) => edge.to === tool.name && edge.fromKind === 'service').map((edge) => edge.from))].sort();

// A service name is lowercase letters, digits and dashes; the regex turns every dash into an underscore.
export const passwordVariable = (service: string): string => `ACL_${service.toUpperCase().replace(/-/g, '_')}_PASSWORD`;

export const secretName = (tool: string, service: string): string => `${tool}-${service}-credentials`;

/** The shell that builds the ACL file at start: default off, a PING-only probe user, one user per client with the hash of its password. */
export function aclScript(clients: string[]): string {
  const users = clients.map(
    (service) => `echo "user ${service} on #$(printf %s "$${passwordVariable(service)}" | sha256sum | cut -d' ' -f1) ~* &* +@all -@admin -@dangerous +info"`,
  );
  return ['set -eu', '{', "  echo 'user default off'", `  echo 'user ${PROBE_USER} on nopass resetkeys -@all +ping'`, ...users.map((line) => `  ${line}`), `} > ${ACL_FILE}`].join('\n');
}

/** One tool: its identity, a Service, a StatefulSet with one volume and the policy its arrows ask for. */
export function toolYaml(tool: ToolRef, settings: ToolSettings, graph: Graph): string {
  const clients = clientsOf(tool, graph);
  return `# ── ${tool.name}: Valkey (${PLUGIN_ID}) ─────────────────────────────────────────────
apiVersion: v1
kind: ServiceAccount
metadata:
  name: ${tool.name}
  namespace: {{ .Values.namespace }}
automountServiceAccountToken: false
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
    - { name: resp, port: ${PORTS.resp}, targetPort: resp, protocol: TCP }
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: ${tool.name}
  namespace: {{ .Values.namespace }}
  annotations:
    # A changed credentials Secret restarts the pod, which rebuilds the ACL file from it.
    reloader.stakater.com/auto: "true"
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
        runAsUser: ${RUN_AS.user}
        runAsGroup: ${RUN_AS.group}
        fsGroup: ${RUN_AS.group}
        seccompProfile:
          type: RuntimeDefault
      volumes:
        - name: acl
          emptyDir: { medium: Memory }
      initContainers:
        - name: acl
          image: ${settings.image}
          command: ["sh", "-c", ${JSON.stringify(aclScript(clients))}]
${clients.length > 0 ? `          env:\n${clients.map((service) => `            - name: ${passwordVariable(service)}\n              valueFrom:\n                secretKeyRef:\n                  name: ${secretName(tool.name, service)}\n                  key: password`).join('\n')}\n` : ''}          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: [ALL]
          volumeMounts:
            - { name: acl, mountPath: /acl }
      containers:
        - name: ${tool.name}
          image: ${settings.image}
          command: ${startCommand(settings)}
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: [ALL]
          ports:
            - { name: resp, containerPort: ${PORTS.resp} }
          readinessProbe:
            exec:
              command: ["valkey-cli", "--user", "${PROBE_USER}", "--pass", "${PROBE_USER}", "--no-auth-warning", "ping"]
            periodSeconds: 5
          resources:
            requests: { cpu: 100m, memory: ${settings.memory} }
            limits: { memory: ${settings.memory} }
          volumeMounts:
            - { name: data, mountPath: /data }
            - { name: acl, mountPath: /acl, readOnly: true }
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
## Valkey (${PLUGIN_ID})

- [ ] Every service an arrow connects to this tool is its own Valkey user. Create the Secret \`<tool>-<service>-credentials\` with the key \`password\` in the project namespace for each of them before the first sync; the chart writes none. The user \`default\` is off. A pod starts only once its Secrets exist; the password is hashed (SHA-256) into the ACL file at start, so the file holds no plain value. There is no TLS here, and only the services an arrow connects can reach port 6379 through the network policy this plugin writes.
- [ ] The memory limit is also the limit of the data set. \`maxmemory\` is not set, so a full container is restarted by the kernel; raise \`memory\` for real use or add an eviction policy in your own configuration.
- [ ] \`persistence\` on keeps an append-only file on the volume; the volume is the only copy, back it up like any stateful volume of the chart (see STATEFUL.md).
`;

export default definePlugin({
  async apply(ctx) {
    const tools = selectTools(ctx.specData, PLUGIN_ID);
    if (tools.length === 0) {
      ctx.log('info', 'no tool is chosen for Valkey — nothing to render');
      return;
    }
    const graph = buildGraph(ctx);
    const settings = settingsOf(ctx.config.options);
    await ctx.workspace.write(TOOLS_TEMPLATE, TOOLS_YAML(tools, settings, graph));
    // The same script as a plain file: tools that run beside this plugin read it instead of rebuilding the users.
    for (const tool of tools) await ctx.workspace.write(aclScriptPath(tool.name), `${aclScript(clientsOf(tool, graph))}\n`);
    for (const tool of tools) ctx.log('info', `${tool.name}: Valkey ${settings.image}, volume ${settings.storage}`);

    const checklistPath = `${CHART_ROOT}/GENESIS-CHECKLISTE.md`;
    const checklist = await ctx.workspace.read(checklistPath);
    if (checklist !== null && !checklist.includes(`## Valkey (${PLUGIN_ID})`)) {
      await ctx.workspace.write(checklistPath, checklist + CHECKLIST_ENTRY);
    }

    if (ctx.plugins.has('genara/nestjs')) await writeClients(ctx);
  },
});
