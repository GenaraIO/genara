# Connections and flows: one graph, workflows as views

Status: **agreed in its core, not implemented** (Raphael, 2026-12-23). The names are `connections` and `flows`. Access
lives only in the graph of connections; flows only reference connections. A connection starts at an identity, a workload
or an actor (roles included). A flow is a set of connections whose ends can be merged. The short forms `databases link`
and `tools link` go away. How a flow gets created is still open (see [Open questions](#open-questions)). `@genara-io/model` lives in this repository and is the contract: the
platform (project-service, history-service, mcp-server, web-frontend, plugin-runner) follows this document.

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
- Access becomes the one normalized graph. Flows reference its connections; they grant nothing themselves.
- Workflows stay as they are, with name and description: the readable view of one data flow. A human who draws an edge on
  a canvas creates a connection. An agent that creates a connection on the command line does **not** create a workflow.
  Creating a flow must still be possible and easy; the UX for that is open.

## Terms

| Today | Here | What it is |
|---|---|---|
| connector (per workflow) | **connection** | One directed edge between two model elements, once per project. |
| workflow | **flow** | A named, described set of connections, and where their ends sit. |
| workflow element | **node** (of a flow) | One placed end, or several merged ends of the same element. One element may have several nodes on one flow. |
| connector | **edge** (of a flow) | One connection of the flow, between two of its nodes. |
| actor element (per workflow), allowed role, "any signed-in caller" | **actor** | An identity that is no workload: anyone (`World`), any signed-in caller, a role of the token, or a named caller. Once per project. |
| `accessControlAllowList`, the "Accesses of …" list | (removed) | Derived from the connections; nothing stores access beside them. |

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

spec.actors: Record<ActorId, {
  name: string;
  description?: string;
  identity:
    | { kind: 'public' }                 // World: no token needed
    | { kind: 'authenticated' }          // any valid token
    | { kind: 'role'; role: string }     // a token whose role claim holds this value
    | { kind: 'named' };                 // a caller the model names but does not check (today's named actors)
}>;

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
  edges: Record<EdgeKey, { connectionId: ConnectionId; fromNode: NodeKey; toNode: NodeKey }>;
  createdAt?; updatedAt?;
}>;

// removed: spec.workflows, spec.accessControlAllowList
```

A caller proves who it is with a claim in its token either way: a workload with its SPIFFE identity, a person with a role.
So roles are actors like `World`, and a connection says which identity may call, workload or actor alike (Raphael,
2026-12-23). The access tab and the endpoint fields `allowedRoles` and `authenticatedAccess` go away. Network plugins
draw network rules from workload → workload connections only; an actor connection is a token rule at the callee and,
for `public`, an exposure at the edge of the cluster. The deny-all marker stays on the endpoint.

### Stable ids

A **connection id is derived from its two ends**, not from a counter:
`cn_` + the first 20 base32 characters of `sha256("<from.type>:<from.id>[#endpointKey]><to.type>:<to.id>[#endpointKey]")`.

- The rule "a connection exists once" becomes a property of the id: drawing the same pair again finds the same id. It
  changes only `access`, and the higher level wins, as `effectiveAccess` already does.
- The id survives migration, re-import, duplication into another project and history: a diff between two versions shows a
  connection as added, removed or changed, never as renamed.
- Element ids are stable already. A connection disappears only when one of its ends is deleted, and then it is gone
  everywhere (cascade).

A **flow id** stays the workflow id it was migrated from; new flows get an id as workflows do today. **Node and edge keys**
are keys within their flow, as element and connector keys are today, and they keep those keys in the migration.

### A flow is a set of connections

A flow holds connections. Each connection has two ends, and each end sits somewhere on the canvas. Ends of the **same
element** can be merged into one node: A→B and B→C merged at B read as A→B→C. Merging works for any two ends of one
element, so A→B and A→C merged at A fan out, and A→C and B→C merged at C fan in. Ends left apart show one element several
times, which keeps a crowded flow readable. That is why an edge names its two nodes and not only its connection.

- Adding a connection to a flow merges each end into the node of its element when the flow has exactly one; otherwise it
  places a new node. Splitting a node and merging two nodes are canvas actions.
- A flow stores no order. The reading order is the direction of the connections.

### Positions

**Per flow, per node.** Each flow keeps its own layout, as each workflow canvas does today. A connection has no position.
The canvas draws it between the two nodes. New nodes are placed on save, as canvas positions are today (64f92d3): the
command line never sends coordinates.

### Actors

Actors are **per project**, not shared across projects. Within a project the migration deduplicates them by name, trimmed
and case-insensitive. Every project has `World` (`public`) and `Signed in` (`authenticated`); a role actor is created on
first use. `World` stays the reserved actor that makes an endpoint public (the rule in mcp-server and
`query_access`/`set_access`). Duplicating a project copies its actors with new ids, as every other element (decision of
2026-12-22).

### Invariants (validation)

1. Both ends of a connection exist in the spec.
2. The pair is one of the allowed kinds (table below), in its direction.
3. `access` only on a connection into a database.
4. Every edge names an existing connection and two nodes of its flow. The refs of those nodes are the connection's `from`
   and `to`, in that order.
5. Deleting an element deletes its connections, and its nodes and edges in every flow. Removing an edge from one flow only
   hides the connection there; it takes no access away. Deleting a flow takes no access away either.
6. A connection that flows still draw is not deleted silently: `canDelete` names those flows, and the delete removes the
   connection from them only when the caller confirms (`--yes` on the command line; without a terminal and without
   `--yes` it is a conflict that lists the flows).
7. A connection that no flow draws is valid, and it is a **warning**: nothing explains why the access exists, so it may be
   one to delete. The connection register, the canvas and `genara pull` show it.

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

An actor is any of `World`, `Signed in`, a role or a named caller. An actor connection says that callers with that identity
may call; for a role it replaces `allowedRoles`, for `Signed in` `authenticatedAccess`.

**One direction only:** database, cron job and actor pairs, because nothing flows out of a database, into a cron job or
into an actor. For these the command line flips the arguments.

**Both directions:** two services, endpoints or processes calling each other, a tool and a service, events. Here the
first argument is the origin. The command line never guesses a direction it cannot read from the types.

## Derivation

`effectiveAccess`, `cronJobLayout` and the plugin-sdk graph read `spec.connections` instead of walking the workflows.
Their outputs stay the same. `workflowIds` becomes `flowIds`, computed from the edges of the flows, and stays only as the
information where a connection is drawn. Plugins that read `spec.workflows` themselves (kafka, nats, nestjs and others) move
to the graph or to `spec.connections`. That is the spec major, and each such plugin takes its next minor (house rule).

## Migration 12 → 13

For each project, deterministic and idempotent:

1. **Actors:** every actor element of every workflow becomes an actor. Equal names (trimmed, case-insensitive) become one.
2. **Connections:** every connector resolves its two elements to refs. Arrows with the same ref pair become one connection
   with the derived id, at the highest `access`. A connector whose element is missing or whose pair is not allowed is
   dropped and reported in the migration log, the way `workflowIssues` reports it today.
3. **Stored access without an arrow:** every allowed entry of a stored allow list (the platform's "Accesses of …") whose
   pair no arrow draws becomes a connection as well (service, endpoint or named actor → endpoint), so no access is lost.
   It lands in no flow, so it shows as a warning. On the Digital Twin 21 of 78 service connections exist only there.
   Entries of `actorType` `ROLE` become role actors and their connections; `AUTHENTICATED` becomes a connection from
   `Signed in`.
4. **Flows:** every workflow becomes a flow with the same id, name and description. Each element becomes a node with
   the same key and position, so two boxes of one element stay two nodes. Each connector becomes an edge with the same
   key, naming the connection it became and its two nodes.

Digital Twin: 959 connectors become about 860 connections and 959 edges, 1003 elements become 1003 nodes in 110 flows,
and 91 actor elements become the distinct actors they name.

## Size

A flow then holds refs, positions and edges that point at connections. The meaning of an edge (its pair and access) is
stored once, not per canvas. That helps a little, but it does not fix the sync limit. A second `genara pull` of the twin fails with 413
`ERR_SYNC_SPEC_TOO_LARGE` (code-generator-service `MAX_PREVIOUS_SPEC_CHARS` 1,000,000 and the 2 MB body limit). The sync
contract should send a version id or hash of the previous spec instead of the whole spec. This is a separate change, in
`@genara-io/sync` (`RequestSync`) and code-generator-service.

## Command line

```
genara model connections <a> <b> [--access read|readwrite]   # create (or raise access); idempotent
genara model connections list [--of <element>] [--flow <flow>]
genara model connections delete <a> <b> | <connection-id>
genara model actors list | create <name> | delete <actor>
genara model flows list | get <flow> | create <name> [--description …] | update | delete
genara model flows add <flow> <a> <b>        # draw an existing connection on a flow, adding a node for each end it lacks
genara model flows remove <flow> <a> <b>     # remove its edge from that flow only
```

**Recognising an argument**, in this order:

1. an element or connection id;
2. an endpoint as `<METHOD> <path>` (`POST /orders`), optionally with its service: `orders:POST /orders`;
3. a name, matched across every kind of element.

**No guessing.** More than one match is a conflict. The error lists every candidate with its kind, name and id, so the next
call names the id. No match names the closest names. `World` always resolves: it is created on first use. Other actors
are created with `actors create`.

`databases link`/`unlink` and `tools link`/`unlink` are removed with the CLI minor that brings `connections`, and
`workflows …` with it. The render warning for an unconnected database (`packages/core/src/spec/model-warnings.ts`) and the
genara skill name `connections` instead.

### Creating a flow

Open. A connection made on the command line lands in no flow. `flows create` plus `flows add` works, but it is not yet the
easy way Raphael wants. A flow collected automatically from one entry point (`--from`) was proposed and rejected.

## Platform

| Surface | Change |
|---|---|
| project-service prisma `model Workflow` (`workflow`, schema.prisma:410) | Tables for connections (id derived as above), actors and flows (nodes and connection ids). A data migration applies the algorithm above to every project. |
| history-service | Stores spec 13 versions. Versions with `workflows` stay as stored and are read through the migration `12 → 13`, so `restore_version` and diffs keep working on them. A restore writes the migrated spec 13. Diffs use the stable connection ids, so an old and a new version compare connection by connection. |
| mcp-server (8 workflow tools) | `connect` and `disconnect` replace `add_workflow_steps` and `remove_workflow_elements` for agents, with the recognition rules above and conflicts that list the ids. `create/get/list/update/delete_flow`, `layout_flow`. The `World` rule reads `spec.actors`. |
| web-frontend canvas | A canvas edits one flow. Drawing an edge creates the connection (or finds it) and adds the edge to the flow. Saving a flow that adds connections says how many before it does. Deleting a flow or an edge takes no access away. |
| web-frontend connections tab | The whole graph as one flowchart, from the same data as the flows: creating an access is drawing one edge, no workflow needed. Connections that no flow draws are marked as warnings. |
| web-frontend access tab of an element | Becomes a view on its connections, of every kind: services, endpoints, roles and other actors, events, external tools, databases. "Accesses of …" goes away. |
| allow list / `query_access` | Derived from connections through `effectiveAccess`, as today from arrows. |
| plugin-runner | Ships model 13 before any plugin pin moves to a version that reads `spec.connections`. |

## Order of rollout

1. `@genara-io/model` 13.0.0: schema, migration `12 → 13`, `effectiveAccess` and friends on connections. The model keeps
   reading 12 through the migration.
2. plugin-sdk graph, then the plugins that read workflows directly, each at its next minor.
3. Local server, studio canvas and `genara model connections|flows` in this repository.
4. Platform: plugin-runner first, then project-service (with the data migration), history-service, mcp-server and
   web-frontend.

## Decided (2026-12-23)

- Names: `connections` (the global edges) and `flows` (the views, today's workflows).
- Flows stay as workflows are: a name, a description, a canvas people read. A human drawing an edge creates a connection.
  A connection created on the command line creates no flow.
- One element may stand several times on one flow.
- `databases link` and `tools link` go away. Ambiguous arguments are conflicts that list the ids to retry with.
- A flow is not collected automatically from an entry point (`--from`).
- Access is the normalized graph of connections; flows reference connections and grant nothing. The stored allow list
  goes away, its entries without an arrow become connections in the migration.
- Roles and any signed-in caller are actors, the `from` of a connection like a workload: a connection says which
  identity may call. The access tab becomes a view on connections.
- Deleting a connection that flows draw needs a confirmation that names them (`canDelete`).
- A flow is a set of connections; ends of the same element can be merged. No stored order.
- A connection that no flow draws is a warning.

## Open questions

1. **Creating a flow.** How does someone get from a set of connections to a readable flow with little effort, on the
   command line and in the studio?
2. **Connections from the command line and the warning.** A connection made on the command line lands in no flow, so it is
   a warning until someone draws it on one. Proposal: `genara model connections <a> <b> --flow <flow>` adds it to a flow
   in the same call, and the skill tells agents to name one.
3. **Named actors.** Today's named actors ("Admin") check nothing. The migration keeps them as `named`; whether each
   becomes a role is for the project owner to decide.
