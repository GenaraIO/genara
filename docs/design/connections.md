# Connections, flows, workloads and functions: one graph, flows as views

Status: **agreed, being built** (Raphael, 2026-12-23 and 2026-12-24). Access lives only in the graph of connections; flows only
reference connections. A service is never the end of a connection: endpoints and functions are, and what a service may do
is derived from them. Workloads group services into what runs as one process. A function is a typed unit of work, called
in process or over RPC depending on the workloads of its two ends. `@genara-io/model` lives in this repository and is the
contract: the platform (project-service, history-service, mcp-server, web-frontend, plugin-runner) follows this document.

## Why

Today a connection exists only as an arrow on a workflow canvas. A workflow is `{ name, description, elements,
connectors }`: its own boxes, and arrows between them. The same logical edge can be drawn on several canvases. On the
Digital Twin (49fec639, 2026-12-23) 959 connectors make 860 distinct edges. `effectiveAccess`
(`packages/model/src/types/access.ts`) already derives the one graph: it counts equal arrows once, at their highest
level, and records the `workflowIds` that draw each one.

Raphael's request (2026-12-23):

- A connection exists once. Search becomes one graph instead of many workflows to look through.
- The command line connects two things without a canvas: `genara model connections <a> <b>`. Each argument is a name, an
  id or another identification. The command line works out which pair it is. When the pair has a direction, the first
  argument is the origin. When only one direction is allowed, it flips the two by itself.
- Access becomes the one normalized graph. Flows reference its connections; they grant nothing themselves.
- Workflows stay as they are, with name and description: the readable view of one data flow. A human who draws an edge
  on a canvas creates a connection. An agent that creates a connection on the command line does **not** create a
  workflow unless it names one (`--flow`). Creating a flow must still be possible and easy; the UX for that is open.

And (2026-12-24):

- **No service wildcard.** Two endpoints of one service may call the same endpoint; for access that means "the service may
  call it", because at least one of its routes does. For the code it matters which endpoint or function calls: a
  generator can template the call there. So the ends of a connection are endpoints and functions, and the service level
  is derived. A service as an end would be a wildcard ("everything of it may"); giving it up enforces least privilege and
  saves the wildcard logic. Explicit is better than implicit. Granting or revoking everything at once is a function of
  the studio and the command line, not a kind of connection.
- **Workloads in the model.** Processes call other processes within a group: a service is a group, and several services
  can be grouped. That is a plugin setting today and belongs in the model. Whether a call stays in process, goes over RPC
  or REST, or travels as an event decides whether services can run apart.
- **Functions.** A process gets an input and an output type, like a primitive function. That makes RPC (gRPC)
  modelable. Processes are called functions from now on.

## Terms

| Today | Here | What it is |
|---|---|---|
| connector (per workflow) | **connection** | One directed edge between two model elements, once per project. |
| workflow | **flow** | A named, described set of connections, and where their ends sit. |
| workflow element | **node** (of a flow) | One placed end, or several merged ends of the same element. One element may have several nodes on one flow. |
| connector | **edge** (of a flow) | One connection of the flow, between two of its nodes. |
| actor element, allowed role, "any signed-in caller", named actor | **actor** | An identity that is no workload: anyone (`World`), any signed-in caller, or a role of the token. Once per project. |
| process | **function** | A unit of work of one service, with an optional input and output type. |
| `groups` option of genara/nestjs and genara/commander | **workload** | Services that run as one process. A service in no workload is a workload of its own. |
| `accessControlAllowList`, the "Accesses of …" list | (removed) | Derived from the connections; nothing stores access beside them. |
| service element on a canvas, "whole service" arrow | (removed) | A service is no end of a connection; the bulk grant replaces it. |

## Schema (spec 13.0.0)

```ts
type ElementRef =
  | { type: 'endpoint'; id: string }       // spec.endpoints
  | { type: 'function'; id: string }       // spec.functions (today's processes)
  | { type: 'event'; id: string }          // spec.events
  | { type: 'cronJob'; id: string }        // spec.cronJobs
  | { type: 'database'; id: string }       // spec.databases
  | { type: 'externalTool'; id: string; endpointKey?: string } // spec.externalTools, optionally one manifest endpoint
  | { type: 'actor'; id: string };         // spec.actors
  // no 'service': a service is never the end of a connection

spec.functions: Record<FunctionId, {      // replaces spec.processes, same ids
  name: string;
  description: string;
  serviceId: string;                      // the service it belongs to, as a process today
  inputDataTypeId?: string;               // what it takes, a data type of the spec
  outputDataTypeId?: string;              // what it returns; absent means nothing
  createdAt?; updatedAt?;
}>;

spec.workloads: Record<WorkloadId, {
  name: string;                           // the app's name, services/<name> as the groups option today
  description?: string;
  serviceIds: string[];                   // a service is in at most one workload; one in none is a workload of its own
  createdAt?; updatedAt?;
}>;

spec.actors: Record<ActorId, {
  name: string;
  description?: string;
  identity:
    | { kind: 'public' }                 // World: no token needed
    | { kind: 'authenticated' }          // any valid token
    | { kind: 'role'; role: string };    // a token whose role claim holds this value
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

// removed: spec.workflows, spec.accessControlAllowList, spec.processes
```

A caller proves who it is with a claim in its token either way: a workload with its SPIFFE identity, a person with a
role. So roles are actors like `World`, and a connection says which identity may call, workload or actor alike (Raphael,
2026-12-23). The access tab and the endpoint fields `allowedRoles` and `authenticatedAccess` go away. Network plugins
draw network rules between workloads, from the connections whose ends sit in different workloads; an actor connection is a
token rule at the callee and, for `public`, an exposure at the edge of the cluster. There is no
deny-all marker: an endpoint is closed until a connection lets a caller in, and only one from `World` makes it public
(2026-12-25; before, an endpoint without entries was public). The migration logs which endpoints that closes.

### Stable ids

A **connection id is derived from its two ends**, not from a counter:
`cn_` + the first 20 base32 characters of `sha256("<from.type>:<from.id>[#endpointKey]><to.type>:<to.id>[#endpointKey]")`.

- The rule "a connection exists once" becomes a property of the id: drawing the same pair again finds the same id. It
  changes only `access`, and the higher level wins, as `effectiveAccess` already does.
- The id survives migration, re-import, duplication into another project and history: a diff between two versions
  shows a connection as added, removed or changed, never as renamed.
- Element ids are stable already. A connection disappears only when one of its ends is deleted, and then it is gone
  everywhere (cascade).

A **flow id** stays the workflow id it was migrated from; new flows get an id as workflows do today. **Node and edge
keys** are keys within their flow, as element and connector keys are today, and they keep those keys in the migration.
A **function id** is the process id it was. A **workload id** is new.

### A flow is a set of connections

A flow holds connections. Each connection has two ends, and each end sits somewhere on the canvas. Ends of the **same
element** can be merged into one node: A→B and B→C merged at B read as A→B→C. Merging works for any two ends of one
element, so A→B and A→C merged at A fan out, and A→C and B→C merged at C fan in. Ends left apart show one element
several times, which keeps a crowded flow readable. That is why an edge names its two nodes and not only its connection.

- Adding a connection to a flow merges each end into the node of its element when the flow has exactly one; otherwise
  it places a new node. Splitting a node and merging two nodes are canvas actions.
- A flow stores no order. The reading order is the direction of the connections.

### Positions

**Per flow, per node.** Each flow keeps its own layout, as each workflow canvas does today. A connection has no
position. The canvas draws it between the two nodes. New nodes are placed on save, as canvas positions are today
(64f92d3): the command line never sends coordinates.

### Actors

Actors are **per project**, not shared across projects. Within a project the migration deduplicates them by name,
trimmed and case-insensitive. Every project has `World` (`public`) and `Signed in` (`authenticated`); a role actor is
created on first use. `World` stays the reserved actor that makes an endpoint public (the rule in mcp-server and
`query_access`/`set_access`). Duplicating a project copies its actors with new ids, as every other element (decision
of 2026-12-22). An actor is the origin of a connection, like an endpoint, a function or a cron job.

**Named actors become roles** (Raphael, 2026-12-24). Today's named actors ("Admin") check nothing. The migration turns
each into a role actor whose role is its name, trimmed. From then on the callee checks the role claim: a caller whose
token lacks it is refused where it was let through before. The migration log lists every actor it turned into a role,
and the release note says so.

### Workloads and the kind of a call

A workload is the set of services that run as one process (today the `groups` option of genara/nestjs; genara/commander
reads the same). The kind of a call is **derived, never stored**: it follows from the types of the two ends and from
whether they sit in the same workload.

| from → to | same workload | different workloads |
|---|---|---|
| endpoint/function → function | in-process call | RPC (gRPC); the function's input and output types are the messages |
| endpoint/function → endpoint | in-process or HTTP, as the plugin renders it | REST over HTTP |
| endpoint/function → event → endpoint/function | event, through the broker | event, through the broker |
| cronJob → function | the scheduler starts it | the scheduler starts it |

Which plugin renders an RPC or an event is installation, not model: the model says that the call crosses workloads, a
plugin (gRPC, kafka, nats) says how. Moving a service into another workload turns in-process calls into RPC without
touching a connection; that is what lets services run apart.

### Bulk grant

`connect <caller> <service>` connects the caller to **every receiver of that service as it is now**: each of
its endpoints and functions. `disconnect <caller> <service>` removes those connections again. The studio
offers the same on a service ("grant everything" / "revoke everything"). A receiver created later gets nothing by itself:
that is least privilege, and the command names how many connections it created or removed.

### Invariants (validation)

1. Both ends of a connection exist in the spec.
2. The pair is one of the allowed kinds (table below), in its direction.
3. `access` only on a connection into a database.
4. Every edge names an existing connection and two nodes of its flow. The refs of those nodes are the connection's
   `from` and `to`, in that order.
5. Deleting an element deletes its connections, and its nodes and edges in every flow. Removing an edge from one flow
   only hides the connection there; it takes no access away. Deleting a flow takes no access away either.
6. A connection that flows still draw is not deleted silently: `canDelete` names those flows, and the delete removes the
   connection from them only when the caller confirms (`--yes` on the command line; without a terminal and without
   `--yes` it is a conflict that lists the flows).
7. A connection that no flow draws is valid, and it is a **warning**: nothing explains why the access exists, so it may
   be one to delete. The connection register, the canvas and `genara pull` show it.
8. A service is in at most one workload; a workload names at least one service, and every service it names exists.
9. A function's input and output types exist among the data types. A function called across workloads without them is a
   **warning**: an RPC needs its messages.

## Allowed pairs and direction

| from | to | meaning | derived as |
|---|---|---|---|
| endpoint, function | database | its service accesses the database at `access` | `resources`, by service |
| endpoint, function, actor, externalTool | endpoint | that caller may call the endpoint | `calls` / `toolCalls` |
| endpoint, function, actor, cronJob | function | that caller calls the function (in process or RPC, see workloads) | `functionCalls` |
| endpoint, function, actor, externalTool | externalTool | that caller calls the tool (or one `endpointKey`); a tool calling another tool stays, as in spec 12 | `toolTargets` |
| endpoint, function | event | its service sends the event | plugin-sdk graph `senders`, kafka, nats |
| event | endpoint, function | its service receives the event | `receivers` |
| externalTool | endpoint, function | the tool calls in | `toolCalls` |

What a service may do is the union of what its endpoints and functions may do: `resources`, the call allow list and the
network rules stay per service, as the SPIFFE identity is per workload. `wholeCalls` goes away.

An actor is any of `World`, `Signed in` or a role. An actor connection says that callers with that identity may call;
for a role it replaces `allowedRoles`, for `Signed in` `authenticatedAccess`.

**One direction only:** database, cron job and actor pairs, because nothing flows out of a database, into a cron job or
into an actor. For these the command line flips the arguments.

**Both directions:** two endpoints or functions calling each other, a tool and an endpoint or function, events. Here the
first argument is the origin. The command line never guesses a direction it cannot read from the types.

## Derivation

`effectiveAccess`, `cronJobLayout` and the plugin-sdk graph read `spec.connections` instead of walking the workflows.
Their outputs keep their shape, minus `wholeCalls`, plus `functionCalls` with the derived kind (in-process or RPC). A caller
is `SERVICE` (by id), `PUBLIC`, `AUTHENTICATED` or `ROLE` (by role); `NAMED_ACTOR` is gone with the named actors.
`workflowIds` becomes `flowIds`, computed from the edges of the flows, and stays only as the information where a
connection is drawn. The plugin-sdk's app units (`buildAppUnits` in `apps.ts`) read `spec.workloads` instead of the
nestjs option. Plugins that read `spec.workflows` or `spec.processes` themselves move to the graph, `spec.connections` or
`spec.functions`. That is the spec major, and each such plugin takes its next minor (house rule).

## Migration 12 → 13

For each project, deterministic and idempotent:

1. **Functions:** every process becomes a function with the same id, name, description and service; no input or output
   type.
2. **Workloads:** every group of the `groups` option of an installed genara/nestjs (and genara/commander) becomes a
   workload with the group's name and services. Two plugins naming the same group become one workload; a service in two
   groups stays in the first and is reported. The option is removed from the plugin configuration.
3. **Actors:** every actor element of every workflow becomes an actor. Equal names (trimmed, case-insensitive) become
   one. `World` becomes `public`; every other named actor becomes a role actor with its name as the role.
4. **Connections:** every connector resolves its two elements to refs. **A service end is written out**: as the origin,
   one connection from each endpoint and function the service has; as the target of a call ("whole service"), one
   connection to each of its endpoints, which is what a whole-service call allows today; into a database, one from each
   endpoint and function. Arrows with the same ref pair become one connection with the derived id, at the highest
   `access`. A connector whose element is missing or whose pair is not allowed is dropped. The log names every dropped
   connector and every written-out service.
5. **Stored access without an arrow:** every allowed entry of a stored allow list (the platform's "Accesses of …")
   whose pair no arrow draws becomes a connection as well (written out like a service end, or from an actor), so no
   access is lost. It lands in no flow, so it shows as a warning. On the Digital Twin 21 of 78 service connections exist
   only there. Entries of `actorType` `ROLE` become role actors and their connections; `AUTHENTICATED` becomes a
   connection from `Signed in`.
6. **Flows:** every workflow becomes a flow with the same id, name and description. Each element becomes a node with
   the same key and position, so two boxes of one element stay two nodes. A service node is replaced by one node per
   element it was written out to, placed in a column from the service node's position. Each connector becomes an edge
   per connection it became, naming its two nodes.

Digital Twin (before the write-out of service ends, which raises the counts): 959 connectors become about 860
connections, 1003 elements become 1003 nodes in 110 flows, and 91 actor elements become the distinct actors they name.

## Size

A flow then holds refs, positions and edges that point at connections. The meaning of an edge (its pair and access) is
stored once, not per canvas. Writing out service ends adds connections. Neither fixes the sync limit: a second
`genara pull` of a project above it fails with 413 `ERR_SYNC_SPEC_TOO_LARGE` (code-generator-service
`MAX_PREVIOUS_SPEC_CHARS` 50,000,000 and the 64 MB body limit; 1,000,000 and 2 MB until 2026-12-26). Genara SaaS is at
about 4 million (estimate, 2026-12-26). The sync contract should send a version id or hash of the previous spec instead of
the whole spec. This is a separate change, in `@genara-io/sync` (`RequestSync`) and code-generator-service.

## Command line

```
genara model connections <a> <b> [--access read|readwrite] [--flow <flow>]   # create (or raise access); idempotent
genara model connect <a> <service> [read|readwrite]                          # every endpoint and function of the service
genara model connections list [--of <element>] [--flow <flow>] [--unflowed]
genara model connections delete <a> <b> | <connection-id> | <a> <service>
genara model actors list | create <name> --role <role> | delete <actor>
genara model functions list | get | create <name> --service <service> [--input <type>] [--output <type>] | update | delete
genara model workloads list | create <name> --services <a> <b> … | update | delete
genara model flows list | get <flow> | create <name> [--description …] | update | delete
genara model flows add <flow> <a> <b>        # draw an existing connection on a flow, adding a node for each end it lacks
genara model flows remove <flow> <a> <b>     # remove its edge from that flow only
```

**`--flow`** (decided 2026-12-24): optional. With it the connection is created and drawn on that flow in one call, as
`flows add` would; without it the connection lands in no flow and is a warning. The genara skill tells agents to name a
flow.

**Recognising an argument**, in this order:

1. an element or connection id;
2. an endpoint as `<METHOD> <path>` (`POST /orders`), optionally with its service: `orders:POST /orders`;
3. a name, matched across every kind of element.

A service name is accepted only with `--all`; without it the error says that a service is no end of a connection and
names `--all`.

**No guessing.** More than one match is a conflict. The error lists every candidate with its kind, name and id, so the
next call names the id. No match names the closest names. `World` and `Signed in` always resolve: they are created on
first use. A role actor is created with `actors create`.

`databases link`/`unlink`, `tools link`/`unlink`, `processes …`, `workflows …` and `access-control …` are removed with
the CLI minor that brings these commands. The render warning for an unconnected database
(`packages/core/src/spec/model-warnings.ts`) and the genara skill name `connections` instead.

### Creating a flow

Open. A connection made on the command line lands in no flow unless `--flow` names one. `flows create` plus
`flows add` works, but it is not yet the easy way Raphael wants. A flow collected automatically from one entry point
(`--from`) was proposed and rejected.

## Platform

| Surface | Change |
|---|---|
| project-service prisma `model Workflow` (`workflow`, schema.prisma:410), `Process` | Tables for connections (id derived as above), actors, flows (nodes and connection ids), workloads; `Process` becomes `Function` with input and output type. A data migration applies the algorithm above to every project. |
| history-service | Stores spec 13 versions. Versions with `workflows` stay as stored and are read through the migration `12 → 13`, so `restore_version` and diffs keep working on them. A restore writes the migrated spec 13. Diffs use the stable connection ids. |
| mcp-server (8 workflow tools, process tools) | `connect` and `disconnect` (with `all`) replace `add_workflow_steps` and `remove_workflow_elements`, with the recognition rules above and conflicts that list the ids. `create/get/list/update/delete_flow`, `layout_flow`, function and workload tools replace the process tools. The `World` rule reads `spec.actors`. |
| web-frontend canvas | A canvas edits one flow. Drawing an edge creates the connection (or finds it) and adds the edge to the flow. Saving a flow that adds connections says how many before it does. Deleting a flow or an edge takes no access away. No service box; a service shows as the group of its endpoints and functions. |
| web-frontend connections tab | The whole graph as one flowchart, from the same data as the flows: creating an access is drawing one edge, no workflow needed. Connections that no flow draws are marked as warnings. "Grant everything" / "revoke everything" on a service. |
| web-frontend access tab of an element | Becomes a view on its connections, of every kind: endpoints, functions, roles and other actors, events, external tools, databases. "Accesses of …" goes away. |
| web-frontend workloads | Where services are grouped; replaces the `groups` field in the nestjs and commander plugin drawers. |
| allow list / `query_access` | Derived from connections through `effectiveAccess`, per service. |
| plugin-runner | Ships model 13 before any plugin pin moves to a version that reads `spec.connections`. |

## Decided

2026-12-23:
- Names: `connections` (the global edges) and `flows` (the views, today's workflows).
- Flows stay as workflows are: a name, a description, a canvas people read. A human drawing an edge creates a
  connection. A connection created on the command line creates no flow unless it names one.
- One element may stand several times on one flow.
- `databases link` and `tools link` go away. Ambiguous arguments are conflicts that list the ids to retry with.
- A flow is not collected automatically from an entry point (`--from`).
- Access is the normalized graph of connections; flows reference connections and grant nothing. The stored allow list
  goes away, its entries without an arrow become connections in the migration.
- Roles and any signed-in caller are actors, the `from` of a connection like an endpoint or a function. The access tab
  becomes a view on connections.
- Deleting a connection that flows draw needs a confirmation that names them (`canDelete`).
- A flow is a set of connections; ends of the same element can be merged. No stored order.
- A connection that no flow draws is a warning.

2026-12-24:
- `genara model connections <a> <b> --flow <flow>` is optional; the skill tells agents to name a flow.
- Named actors become role actors with their name as the role; `identity.kind: 'named'` does not exist.
- A service is neither `from` nor `to` of a connection. The migration writes service ends out to the service's endpoints
  and functions; whole-service calls become calls to each endpoint.
- Bulk grant and revoke: "everything" means every receiver of the target service, its endpoints and functions.
- Connections, workloads and processes as typed functions come in one spec major.
- Processes are called **functions** from now on, everywhere: spec (`spec.functions`), command line
  (`genara model functions`), studio, plugins, skill and docs. `processes` remains only in the migration's 12 shapes.
- No rule in the design limits how far the model may grow.

## Open questions

1. **Creating a flow.** How does someone get from a set of connections to a readable flow with little effort, on the
   command line and in the studio?
2. **Function types.** One input and one output data type per function (proposed above), or several named parameters?
