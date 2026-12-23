# Connections and flows: one graph, workflows as views

Status: **draft, not agreed**. Nothing is implemented. The names `connections` and `flows` are working titles. Raphael has
not chosen them yet (see [Open questions](#open-questions)). `@genara-io/model` lives in this repository and is the
contract: the platform (project-service, history-service, mcp-server, web-frontend, plugin-runner) follows this
document once it is agreed.

## Why

Today a connection exists only as an arrow on a workflow canvas. A workflow is
`{ name, description, elements, connectors }`: its own boxes, and arrows between them. The same logical edge can be
drawn on several canvases. On the Digital Twin (49fec639, 2026-12-23) 959 connectors make 860 distinct edges.
`effectiveAccess` (`packages/model/src/types/access.ts`) already derives the one graph: it counts equal arrows once, at
their highest level, and records the `workflowIds` that draw each one.

Raphael's request (2026-12-23):

- A connection exists once. Search becomes one graph instead of many workflows to look through.
- The command line connects two things without a canvas: `genara model connections <a> <b>`. Each argument is a name, an
  id or another identification. The command line works out which pair it is. When the pair has a direction, the first
  argument is the origin. When only one direction is allowed, it flips the two by itself.
- Workflows stay as they are, with name and description: the readable view of one data flow. A human who draws an edge on
  a canvas creates a connection. An agent that creates a connection on the command line does **not** create a workflow.
  Creating a flow must still be possible and easy; the UX for that is open.

## Terms

| Today | Here | What it is |
|---|---|---|
| connector (per workflow) | **connection** | One directed edge between two model elements, once per project. |
| workflow | **flow** | A named, described view: which elements and which connections it shows, where they sit. |
| workflow element | **node** (of a flow) | One element placed on one flow. |
| actor element (per workflow) | **actor** | A named outside caller ("World", "Admin"), once per project. |

## Schema (spec 13.0.0)

```ts
type ElementRef =
  | { type: 'service'; id: string }        // spec.services
  | { type: 'endpoint'; id: string }       // spec.endpoints
  | { type: 'process'; id: string }        // spec.processes
  | { type: 'event'; id: string }          // spec.events
  | { type: 'cronJob'; id: string }        // spec.cronJobs
  | { type: 'database'; id: string }       // spec.databases
  | { type: 'externalTool'; id: string; endpointKey?: string } // spec.externalTools, optionally one manifest endpoint
  | { type: 'actor'; id: string };         // spec.actors

spec.actors: Record<ActorId, { name: string; description?: string }>;

spec.connections: Record<ConnectionId, {
  from: ElementRef;
  to: ElementRef;
  access?: 'read' | 'readwrite';   // only on a connection into a database; absent means readwrite
  createdAt?; updatedAt?;
}>;

spec.flows: Record<FlowId, {
  name: string;                    // displayNameType, as workflow names today
  description?: string;
  nodes: Record<NodeKey, { ref: ElementRef; position: { x: number; y: number } }>;
  connectionIds: ConnectionId[];   // what this flow shows; both ends must be nodes of the flow
  createdAt?; updatedAt?;
}>;

// removed: spec.workflows
```

### Stable ids

A **connection id is derived from its two ends**, not from a counter:
`cn_` + the first 20 base32 characters of `sha256("<from.type>:<from.id>[#endpointKey]><to.type>:<to.id>[#endpointKey]")`.

- The rule "a connection exists once" becomes a property of the id: drawing the same pair again finds the same id. It
  changes only `access`, and the higher level wins, as `effectiveAccess` already does.
- The id survives migration, re-import, duplication into another project and history: a diff between two versions shows a
  connection as added, removed or changed, never as renamed.
- Element ids are stable already. A connection disappears only when one of its ends is deleted, and then it is gone
  everywhere (cascade).

A **flow id** stays the workflow id it was migrated from; new flows get an id as workflows do today. A **node key** is
`<type>:<id>`, derived from its ref, so an element appears at most once per flow. Today's canvases allow two boxes for
one element; the migration merges them (see below).

### Positions

**Per flow, per node.** Each flow keeps its own layout, as each workflow canvas does today. A connection has no position.
The canvas draws it between the two nodes. New nodes are placed on save, as canvas positions are today (64f92d3): the
command line never sends coordinates.

### Actors

Actors are **per project**, not shared across projects. Within a project the migration deduplicates them by name, trimmed
and case-insensitive. `World` stays the reserved actor that makes an endpoint public (the rule in mcp-server and
`query_access`/`set_access`). Duplicating a project copies its actors with new ids, as every other element (decision of
2026-12-22).

### Invariants (validation)

1. Both ends of a connection exist in the spec.
2. The pair is one of the allowed kinds (table below), in its direction.
3. `access` only on a connection into a database.
4. Every id in `flow.connectionIds` exists, and both its ends are nodes of that flow.
5. Deleting an element deletes its connections and its nodes in every flow. Deleting a connection removes it from every
   flow. Removing it from one flow only hides it there.

## Allowed pairs and direction

The semantics are today's, as `effectiveAccess`, `cronJobLayout`, the plugin-sdk graph and the event plugins read the
arrows:

| from | to | meaning | derived as |
|---|---|---|---|
| service, endpoint, process | database | the service accesses the database at `access` | `resources` |
| service, endpoint, process, actor, externalTool | endpoint | that caller may call the endpoint | `calls` / `toolCalls`, the allow list |
| service, endpoint, process, actor, externalTool | service | that caller may call the whole service | `wholeCalls` / `toolCalls` |
| service, endpoint, process, actor, externalTool | externalTool | that caller calls the tool (or one `endpointKey`) | `toolTargets` |
| service, endpoint, process | event | the service sends the event | plugin-sdk graph `senders`, kafka, nats |
| event | service, endpoint, process | the service receives the event | `receivers` |
| cronJob | process | the cron job starts the process | `cronJobLayout` |

**One direction only:** database, cron job and actor pairs, because nothing flows out of a database, into a cron job or
into an actor. For these the command line flips the arguments.

**Both directions:** two services, endpoints or processes calling each other, a tool and a service, events. Here the
first argument is the origin. The command line never guesses a direction it cannot read from the types.

## Derivation

`effectiveAccess`, `cronJobLayout` and the plugin-sdk graph read `spec.connections` instead of walking the workflows.
Their outputs stay the same. `workflowIds` becomes `flowIds`, computed from `flow.connectionIds`, and stays only as the
information where an edge is drawn. Plugins that read `spec.workflows` themselves (kafka, nats, nestjs and others) move
to the graph or to `spec.connections`. That is the spec major, and each such plugin takes its next minor (house rule).

## Migration 12 → 13

For each project, deterministic and idempotent:

1. **Actors:** every actor element of every workflow becomes an actor. Equal names (trimmed, case-insensitive) become one.
2. **Connections:** every connector resolves its two elements to refs. Arrows with the same ref pair become one connection
   with the derived id, at the highest `access`. A connector whose element is missing or whose pair is not allowed is
   dropped and reported in the migration log, the way `workflowIssues` reports it today.
3. **Flows:** every workflow becomes a flow with the same id, name and description. Each element becomes the node
   `<type>:<id>` at its position. Two boxes of one element merge into one node at the first box's position.
   `connectionIds` lists the connections its connectors became.

Digital Twin: 959 connectors become about 860 connections, 1003 elements become nodes in 110 flows, and 91 actor elements
become the distinct actors they name.

## Size

A flow then holds only refs and positions. The edges are stored once, not per canvas, and the 99 duplicate edges of the
twin go away. That helps, but it does not fix the sync limit. A second `genara pull` of the twin fails with 413
`ERR_SYNC_SPEC_TOO_LARGE` (code-generator-service `MAX_PREVIOUS_SPEC_CHARS` 1,000,000 and the 2 MB body limit). The sync
contract should send a version id or hash of the previous spec instead of the whole spec. This is a separate change, in
`@genara-io/sync` (`RequestSync`) and code-generator-service.

## Command line

```
genara model connections <a> <b> [--access read|readwrite] [--flow <flow>]   # create (or raise access); idempotent
genara model connections list [--of <element>] [--flow <flow>]
genara model connections delete <a> <b> | <connection-id>
genara model flows list | get <flow> | create <name> [--from <element>] [--description …] | update | delete
genara model flows add <flow> <a> <b>        # show an existing connection on a flow (adds the nodes)
genara model flows remove <flow> <a> <b>     # hide it on that flow only
```

**Recognising an argument**, in this order:

1. a connection or element id;
2. a kind prefix: `db:shop`, `service:orders`, `actor:World`, `event:OrderPlaced`, `cron:nightly`, `tool:stripe`,
   `process:charge`;
3. an endpoint as `<service>:<METHOD> <path>` (`orders:POST /orders`), or `<METHOD> <path>` when only one service has it;
4. a bare name, matched across every kind.

More than one match is an error that lists the candidates with their prefixed form, so the next call can be exact. No
match names the closest names. `World` and any other unknown name after `actor:` creates the actor; a bare unknown name
does not.

`databases link`/`unlink` and `tools link`/`unlink` become short forms of `connections` and stay for compatibility.
`workflows …` stays as a deprecated alias of `flows …` for one CLI minor.

### Creating a flow (proposal)

`genara model flows create Checkout --from "orders:POST /orders"` starts at an entry point: an endpoint, an actor or a cron
job. It takes every connection reachable downstream from there, places the nodes, and saves the flow. Trim it with
`flows remove`. In the studio, the same thing is "Flow from here" on a node. A flow is then "the data flow from one entry
point". An agent creates one with one command, and people can still read it.

## Platform

| Surface | Change |
|---|---|
| project-service prisma `model Workflow` (`workflow`, schema.prisma:410) | Tables for connections (id derived as above), actors and flows (nodes and connection ids). A data migration applies the algorithm above to every project. |
| history-service | Stores spec 13 versions. Diffs use the stable connection ids. Older versions are read through the migration. |
| mcp-server (8 workflow tools) | `connect` and `disconnect` replace `add_workflow_steps` and `remove_workflow_elements` for agents, with the recognition rules above. `create/get/list/update/delete_flow`, `layout_flow`. The `World` rule reads `spec.actors`. |
| web-frontend canvas | A canvas edits one flow. Drawing an edge creates the connection (or finds it) and adds it to the flow. Deleting asks whether to delete it from this flow or everywhere. A connection register lists the whole graph. The 2 MB canvas PUT shrinks, because edges are not duplicated. |
| allow list / `query_access` | Derived from connections through `effectiveAccess`, as today from arrows. |
| plugin-runner | Ships model 13 before any plugin pin moves to a version that reads `spec.connections`. |

## Order of rollout

1. `@genara-io/model` 13.0.0: schema, migration `12 → 13`, `effectiveAccess` and friends on connections. The model keeps
   reading 12 through the migration.
2. plugin-sdk graph, then the plugins that read workflows directly, each at its next minor.
3. Local server, studio canvas and `genara model connections|flows` in this repository.
4. Platform: plugin-runner first, then project-service (with the data migration), history-service, mcp-server and
   web-frontend.

## Open questions

1. **Names.** Proposal: `connections` + `flows`. Alternatives: connections + diagrams, links + flows (but `link` is
   already a verb of databases and tools), dependencies + views, connections + journeys or scenarios. `processes` is taken.
2. **Creating a flow.** Is `flows create --from <entry>` the right UX, and "Flow from here" in the studio?
3. **Same element twice on one canvas.** The migration merges the boxes. Does any canvas need two boxes of one element for
   readability?
4. **Short forms.** Keep `databases link` and `tools link` as aliases, or remove them with the CLI minor that brings
   `connections`?
