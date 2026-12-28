# A plugin applies to elements (specification 14)

An installed plugin names the elements it applies to: services, events, databases, cron jobs, external tools, fields.
There is one mechanism for all of them. It replaces `serviceIds`, `databaseIds`, `cronJobIds`, `toolIds`,
`serviceConfiguration`, `refinements` and `enabled` of specification 13.

## The rules

1. **The list says what it says.** An empty list means the plugin applies to no element. There is no "all".
2. **A plugin declares the types it can apply to** in its manifest. Every other type is refused.
3. **A plugin of no type serves the project as a whole**, such as `genara/helm`. Its list stays empty.
4. **Settings of one element sit on its entry** and go on top of the settings of the installation.
5. **One technology per element.** A service has one framework, an event has one broker. Other plugins share an element.
6. **Connections bring a technology into a service.** An event names its broker. Every service that sends or receives the
   event gets the client of that broker for its framework. Nobody chooses a broker on a service.
7. **A new element starts with what all others of its type have.** The first element of a type gets every installed plugin
   of that type, unless two would compete for the one place of rule 5. A caller can name the plugins instead.
8. **Deleting an element deletes its entries.** The plugin stays installed.
9. **A plugin that depends on a framework follows it.** By default `genara/zod` gets the services of `genara/nestjs`, and
   none that `genara/fastapi` renders. A person can still choose others.
10. **Prisma keeps its databases.** `genara/alembic` and `genara/goose` skip a database a service uses through
    `genara/prisma`, with a line in the log.
11. **Left out means unchanged.** A request that names an element without settings keeps the ones it has. `{}` clears them.

## The specification

```json
{
  "id": "genara/nats",
  "version": "0.12.0",
  "configuration": {},
  "appliesTo": [
    { "type": "event", "id": "invoice-paid" },
    { "type": "event", "id": "order-shipped", "configuration": { "options": { "maxAge": "7d" } } }
  ]
}
```

- An entry names an element as a connection does, by `type` and `id`. The types are `service`, `event`, `database`,
  `cronJob`, `externalTool` and `field`.
- `appliesTo` is required, and unknown keys are refused. A specification 13 therefore fails to parse instead of being
  read as something else.
- An entry of type `field` carries `"configuration": { "type": "MONEY" }`, the type the plugin refines the field to.
- An id the specification does not hold is ignored by the renderer. The server does not store one.

## The manifest

```json
"appliesTo": ["event"]
```

- Absent means `[]`. Nothing is derived from other fields any more.
- What a plugin contributes has to fit: `target: "service"` and `contributes.runtime` need `service`,
  `contributes.persistence` needs `database`, `contributes.externalTool` needs `externalTool`, `contributes.jobRuntimes` needs
  `cronJob`, `contributes.messaging` needs `event`.
- `persistence[].binding` and `jobRuntimes[].default` are gone. A plugin serves the databases and cron jobs it names.

## The database

```
plugin_installation_element
  plugin_installation_id   -> plugin_installation, cascade
  element_type             service | event | database | cronJob | externalTool | field
  element_id               no foreign key: the target depends on element_type
  config                   settings of this element, {} without any
  primary key (plugin_installation_id, element_type, element_id), index (element_type, element_id)
```

The server checks on every write that the element exists in the project and that the manifest declares its type. The one
function that deletes elements removes their entries in the same transaction, as it does for connections.

## From 13 to 14

`migrateSpec13To14` in `@genara-io/model` writes out what an empty list meant:

| Plugin | An empty list in 13 meant |
|---|---|
| a plugin of type `service` | every service |
| `genara/commander` | no service |
| `genara/biome`, `prettier`, `valibot`, `zod`, `swagger`, `mongoose`, `pgvector`, `valkey`, `eslint` | the services of `genara/nestjs`; every service without it |
| a plugin of type `database` | every database it can store |
| `genara/alembic`, `genara/goose` | the relational databases no service uses through `genara/prisma` |
| cron jobs, tools | none |

`genara/kafka` applies to the events its services send or receive. `genara/nats` applies to all events `genara/kafka`
does not take. A plugin that was switched off is left out.
