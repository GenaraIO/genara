import type { ChartModel as Graph } from './capabilities.js';

/**
 * The two documents that make this backend's promises checkable from outside. They are not
 * decoration: GUARANTEES.md is the list genara/docker-compose has to answer item by item, and
 * STATEFUL.md is what turns "do not delete the database" from a hope into a named decision.
 */

export const GUARANTEES_MD = (graph: Graph): string => `# Guarantees this deployment backend provides

Generated. One line per guarantee the specification implies, and what THIS backend does about it.
The list exists so a second backend can be held to it: a backend that cannot deliver a guarantee
must refuse or warn loudly — never degrade silently. \`genara/docker-compose\` answers exactly
this table.

| Guarantee | Where it comes from | How this chart delivers it |
| --- | --- | --- |
| Service-to-service call | \`connections\` between endpoints and functions of two services | \`workloads[].callers\` -> both halves of the network edge, plus the derived \`*_URL\` env |
| Caller identity | the same entry | SPIFFE SVID per workload (\`templates/identity.yaml\`); the certificate CN is the identity |
| Caller role | \`connections\` from a role actor | nothing in the chart: a role is a claim in the caller's token, not a network peer. No catalog plugin checks it in the service |
| Mutual TLS | implied by every internal edge | not delivered: no catalog plugin writes the policies that would require it |
| Default deny | platform baseline | the namespace carries \`genara.io/managed\`, which is what the cluster-wide deny policy selects on |
| Pod Security Standards | platform baseline | \`pod-security.kubernetes.io/enforce: restricted\` on the namespace, plus per-container \`drop: ["ALL"]\` |
| Relational database | \`capability:database\` (a connection into a database) | one CNPG \`Database\` per spec database (a group of genara/postgresql is one), owned by its migrator; a role per service with grants from the arrow's access level; certificate auth, CN = database user |
| Public route | graph root (nothing may call it) | \`HTTPRoute\` on the platform gateway, identity headers stripped at the edge; with \`genara/envoy\` one route for the project host lands on its Envoy (\`edge.frontDoor\`), which fans out by \`/<workload>\` |
| Plaintext variable | \`variables\` (kind plaintext) + \`variableServiceAssociations\` | \`workloadEnv.<workload>\`: the service's own value, else the project default; a values file per environment overrides single keys (a map merges, a list would be replaced) |
| Secret delivery | \`variables\` (kind secret) + \`variableServiceAssociations\` | \`workloads[].secrets\` names the keys; \`genara/openbao\` delivers them (ExternalSecret, then env or \`/run/secrets/<KEY>\` per \`secretDelivery\`). Without it the generation warns |

## What this chart does NOT decide

\`domain\` and \`trustDomain\` are injected by the platform at sync time. They describe the cluster,
not the project. A literal default here would be wrong the first time the chart is deployed
somewhere else, and wrong quietly — so they are empty, and \`templates/_helpers.tpl\` fails the
render rather than emitting a route to nowhere.

## Findings from this generation

${
  graph.findings.length === 0
    ? '_None._'
    : graph.findings.map((finding) => `- **${finding.code}** (${finding.severity}): ${finding.message}`).join('\n')
}
`;

export const STATEFUL_MD = (graph: Graph): string => {
  const rows = [
    ...graph.databases.map(
      (database) =>
        `| \`Cluster/${graph.namespace}-postgres\` + \`Database/${database.name}\` | ${database.services.map((member) => member.name).join(', ') || 'no service yet'} | application data |`,
    ),
  ];

  return `# Stateful resources in this chart

Everything in this chart is disposable except what is listed here. A route, a policy or a
deployment can be dropped and re-derived on the next generation. These cannot: they hold data
that no generator can reproduce.

${
  rows.length === 0
    ? '_No service in this specification has a database or a cache, so this chart carries no state._\n'
    : `| Resource | Belongs to | Holds |
| --- | --- | --- |
${rows.join('\n')}
`
}
## What happens when a database disappears or a service loses its connection

A service whose last connection into a database is gone loses its grants on the next
migration run; the data stays. A database removed from the specification is handled like this:

Nothing, automatically — and that is the point. The objects carry
\`helm.sh/resource-policy: keep\`, which per Helm's documentation "instructs Helm to skip deleting
this resource when a helm operation (such as \`helm uninstall\`, \`helm upgrade\` or
\`helm rollback\`) would result in its deletion".

Read the other half of that before relying on it: the resource is then **orphaned**. Helm stops
managing it entirely, and a later \`helm install --replace\` on the same release can trip over it.
That is the intended trade — dropping a database has to be somebody's decision, and an orphan is
a visible one. Deleting the data silently would be the alternative, and it is not recoverable.

So when a database disappears from the specification:

1. Its migration job and the migrator's identity are removed normally.
2. The roles, the \`Database\` and the underlying volume stay, now unmanaged.
3. Someone decides: migrate the data out, or delete the objects by hand.

Step 3 is a human step on purpose. It is not a gap in this plugin.
`;
};
