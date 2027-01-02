# Plugin guide

What a plugin has to do so that it works with every other plugin.
How to build one, file by file, is in [Writing a plugin](../packages/plugin-sdk/AUTHORING.md).

In a hurry: go to the [checklists](#checklists) or to [when something is broken](#when-something-is-broken).

## The idea

The model says what a project is. Plugins turn it into code, and no plugin does it alone.
A Dockerfile is only right if the framework says how it is built.
A certificate only protects a call if the framework makes that call in a place the certificate plugin can reach.

So every plugin has two sides: what it **takes from others** and what it **owes to others**.

```mermaid
flowchart LR
  M[Model] --> F[Framework]
  V[Validation] -->|types and rules| F
  F -->|runtime| D[Container and CI]
  F -->|apps, addresses, variables| H[Deployment]
  F -->|code to build on| T[Events, API document, identity, cache]
  P[Persistence] --> F
```

| Kind | Examples | Owes to the others |
| --- | --- | --- |
| Framework | nestjs, fastapi, spring-boot, gin | A running app per service, and everything in [F1 to F13](#framework-plugins) |
| Validation | zod, pydantic, ozzo-validation | How a type and each of its rules look: `modelDeclaration`, `typeMappings`, `constraintMappings` |
| Persistence | prisma, sqlalchemy, gorm | Tables and a client for the language it is written for |
| On top of frameworks | kafka, nats, openapi, spire, valkey | The same feature in every framework, see [T1 to T8](#plugins-on-top-of-frameworks) |
| Delivery | dockerfile, gitlab-ci-yml, helm, docker-compose | Works for any framework, and names none: it reads the manifest |

## Every plugin

- **E1. Read the model, never guess.** What the model does not say, the plugin does not write.
- **E2. Write only what stays.** No placeholder, no sample, no "not implemented". A method without logic is empty; in Java one that answers returns `null`, since javac builds none without a return.
- **E3. Use the native way.** Take what the framework or its own documentation offers. Write your own code only if nothing fits.
- **E4. No switch for what is always right.** An option is for a real choice. A feature that should be on is on.
- **E5. Same model, same bytes.** No clock, no network, no randomness. A second render changes nothing.
- **E6. Import no other plugin.** Read its files through `ctx.workspace` and its manifest through `ctx.plugins`.
- **E7. Say who you need.** `dependencies` for what must be there, `extends` for what you adapt to. Both with a version range.
- **E8. List every path you touch** in `ownedPaths`, also the files of others.
- **E9. Text of the model is data.** A name or description must never become code. Quote it with the helpers of the SDK.
- **E10. Fail loudly.** If a text you replace is missing, stop the render. If you skip a service, log a warning with its name.
- **E11. Keep secrets out.** A secret has a name in the output, never a value. No token appears in a log.

## Framework plugins

A framework plugin renders the whole model. A part it cannot render is a gap, and a gap is written down.

| | Part of the model | What the app needs |
| --- | --- | --- |
| **F1** | Endpoints | A route per endpoint with its method, path, status codes and answer type. Input from path, query, header, form and body |
| **F2** | Data types | A type per data type the app uses. Inherited fields are already copied into the type |
| **F3** | Enums | Only the values of the enum pass, narrowed by `enumValues` of the field |
| **F4** | Rules | Every rule in `constraints` is checked before a handler runs. The rules of a rule set are already on the field |
| **F5** | Variables | The code reads each one from the environment. A missing one stops the start and is named |
| **F6** | Connections into the app | Who may call a route, see [access](#access). The manifest says so in `enforcesAccess` |
| **F7** | Connections out of the app | A client per called service, only with the connected routes, see [calls](#calls-to-other-services) |
| **F8** | Functions | A method per function with its input and output type, which its callers can reach |
| **F9** | Events | Sending and receiving with the payload type. The broker comes from a messaging plugin |
| **F10** | – | `contributes.runtime.container`: how the image is built |
| **F11** | – | `contributes.runtime.toolchain` and `test`: how CI installs and tests |
| **F12** | Workloads | The services of one workload share one app. Calls between them need no network |
| **F13** | – | A place others can build on: one file that starts the server, one place that builds the HTTP client |

### Services that share one app

A workload is a group of services in one app, such as the whole project in a monolith. A framework with `target: 'service'` gets that app as **one service**, so it has nothing to group:

- The service has the name of the workload and the endpoints, functions and variables of its members.
- Every path starts with the name of its member: `/orders/shipments`.
- Two members may use one name. The later one then says its service too: `billingList`.
- `ctx.sharedApps[serviceId].parts` says what came from which member. Use it to give every member files of its own.
- `ctx.sharedApps[serviceId].innerEndpointIds` are the endpoints only the app itself calls. Write a method for them and no route.
- `ctx.modelData` is the project as people see it. Use it to write a document about the model.

Two members with different values for one variable cannot share an app, and the render says so. A framework with `target: 'project'` groups the services itself, as `genara/nestjs` does.

### Calls and events

A connection between two methods is one line in the caller. Every framework writes the same lines:

- The lines of a method keep their order: endpoints and functions first, events last. A new connection moves no line.
- A connection that closes a circle gets no line, and the log names it. The newest one gives way.
- A value is handed over only if the model has it. If it is missing, leave it out: the compiler then names it.

An event that arrives is read as its data type. Two failures are not the same:

| What fails | What the app does |
| --- | --- |
| The event is no JSON, or breaks a rule of its type | One error in the log, then the next event. A second try would fail the same way |
| The method throws, a database is away | The event comes again until the method takes it. None is lost |

The log names the topic, the place and the fields. It never holds the content: an event can carry personal data.
Only reading the event counts as the first case. The same error thrown inside a method is the second one.

A cron job starts a function on a schedule. No plugin renders that schedule today, so F8 ends at the method.

`plugins/catalog-checks/tests/coverage.test.ts` renders one project through every framework and checks F1 to F11.
Its list `KNOWN_GAPS` says what each framework lacks today. A new framework without a list fails the test.

### A broker for every framework

The event names its broker, and the connections bring it into the services. Two brokers can work in one app.
Both sides read the name in `contributes.messaging.name`, such as `Kafka`:

| Framework | The broker plugin writes | The framework plugin writes |
| --- | --- | --- |
| NestJS | `KafkaService` in `src/kafka.service.ts`, with a `send…` method per event and `on` | The calls, and a file with the handlers |
| FastAPI | `Kafka` and `Consumer` in `app/kafka.py` | The calls, and `app/consumers.py` |
| Spring Boot | `KafkaPublisher` in the package `kafka`, and what reads the events; for a broker Spring has no listener for, also the annotation `NatsListener` | The calls, and `KafkaHandlers` |
| Gin | `Client`, `New` and `On` in `internal/kafka` | `KafkaEvents`, the handlers, and the start in `main.go` |

A framework plugin finds its brokers with `listServiceBrokers`. It names no broker plugin.
An event without a client for the framework gets no code. The log says so and names the event.

### Access

The connections of the model decide who may call a route. Every framework answers the same way:

| Connection into the endpoint | Who gets in |
| --- | --- |
| From World | Anyone, without a token |
| From Signed in | Any valid token |
| From a role | A token with the role in `roles` |
| From a service | A token of that service |
| None | Nobody |

- No valid token gets 401. A valid token the route does not name gets 403.
- A token is a JWT in `Authorization: Bearer`. The app checks signature, `iss`, `aud`, `exp` and `sub`.
- A service that calls for a user stands in `act`. Then only the rule for the service counts, never the roles of the user.
- The app does not start without `AUTH_ISSUER` and `AUTH_JWKS_URL`.
- An issuer that does not answer is no fault of the caller: the app answers 503, neither 401 nor 500.
- Requests that arrive together share one load of the keys. Tokens with unknown key ids cause at most one load in 30 seconds.
- An app is checked only if one of its routes asks for a role or a signed-in caller.

`plugins/nestjs/tests/access-cases.ts` holds the callers and the answers. A new framework runs the same table against a running app.

### Calls to other services

- The address comes from `<APP>_URL`, such as `ORDERS_URL`. Deployment plugins set it.
- A path value is encoded. An empty one, `.` and `..` are refused, because they lead to another route.
- A call ends after ten seconds. A failed one raises an error with the status and the answer, and the route answers 502.
- In NestJS, `<APP>_TIMEOUT_MS` sets another limit for one app. The app does not start with a wrong value. Every method of a client also takes an `AbortSignal` as its last argument, which ends the call earlier.
- In NestJS, a call without an answer writes one line to the log: the app, the method, the route pattern and the error code. It never holds a filled path, a header, a body or a token.
- A service that checks its callers gets a token from `AUTH_TOKEN_URL`:
  - In a request with a token, that token is exchanged for one of the other service (RFC 8693).
  - Otherwise the app shows a token of its own (client credentials).
- A token of one caller is never used for another one.

### What the app reads from its environment

| Variable | Meaning |
| --- | --- |
| `PORT` | Where the app listens, on every address of the container |
| `HOST` | Only in a workload: the address to listen on |
| Every variable of the model | In `CONSTANT_CASE`. A file variable holds the path of the file |
| `SECRETS_DIR` | A folder with one file per variable. A file fills a missing variable and never replaces a set one |
| `<APP>_URL` | The address of an app this one calls |
| `<APP>_TIMEOUT_MS` | NestJS only: how long a call to that app may take, in milliseconds. Empty means 10000 |
| `DATABASE_URL`, `<DATABASE>_DATABASE_URL` | One database, or one of several |
| `AUTH_ISSUER`, `AUTH_JWKS_URL` | Who issues the tokens of the callers |
| `AUTH_TOKEN_URL`, `AUTH_CLIENT_SECRET` | Where the app gets tokens for other services |

`.env-example` lists every variable the app reads, each with a line that says what it is.

### Container and tests

`genara/dockerfile` and `genara/gitlab-ci-yml` know no framework. They read `contributes.runtime` of your manifest:

- `toolchain`: the image and the install command of the language.
- `test`: the command, and where the JUnit report is.
- `container.image`: a small image without a shell where the language has one. Pin it by digest.
- `container.builder`: the image and the commands of the build stage, if the image builds the app itself.
- `container.copy`, and exactly one of `entrypoint` and `cmd`.
- The container runs as user 65532 and writes nothing into its own image.

If the Dockerfile is wrong for your framework, change the manifest. A special case in `genara/dockerfile` helps only you.

## Plugins on top of frameworks

A broker, an API document, an identity or a cache belongs to no language. Such a plugin serves every framework.

- **T1. Reach every framework.** If a new one arrives, support it, or list it in `KNOWN_REACH` of the coverage test.
- **T2. One file per framework** in `src/`, such as `src/nestjs.ts` and `src/fastapi.ts`. What they share stays in one place.
- **T3. Frameworks are soft.** Name them in `extends`, not in `dependencies`. A project may have only one of them.
- **T4. Follow the choice.** `appliesTo` of the manifest names the kinds of elements your plugin takes. The project names the elements. Ask with `listElements`, `appliesTo` or `rendersService`.
- **T4a. An empty list means none.** Never read it as all. A plugin that depends on a framework gets the services of that framework by itself.
- **T5. Same behaviour everywhere.** One table of cases, run against a running app of each framework. `plugins/nats/tests/running-apps.ts` is such a table for a broker.
- **T6. Warn about the rest.** Name every service you cannot serve, and why.
- **T7. Say what you replace.** Two plugins for the same job name each other's id in `conflictsWith`. In `leftovers.test.ts` a project takes one of them.
- **T8. Name the product, not the protocol.** Kafka and NATS are products. MQTT and AMQP are protocols: nobody can tell which server or library they get. The description names the library of every framework.

A plugin that replaces an older one shows that in a test: swap them in a project and list the files that change.

A technology of its own is a plugin of its own. A framework plugin does not bring in an API document, a broker or a cache.
If a framework has one built in, the plugin for that technology decides whether it is on.

Close the upper end of every range on a plugin below 1.0.0 at its next minor, such as `>=0.7.0 <0.25.0`.
If you replace text of another plugin, close it above 1.0.0 too, such as `>=1.22.0 <1.24.0`.
The next version may write another text, and then your render stops.

## Checklists

Work from top to bottom. Stop at the first "no" and fix it.

### New framework

1. [ ] Read F1 to F13. Decide for each one: the native way, with a link to its documentation.
2. [ ] Manifest: `runtime` with `toolchain`, `test` and `container`. `enforcesAccess` only once the check works.
3. [ ] Copy the shared files that read the model, such as `route-access.ts`. Add them to `FILE_COPIES` in catalog-checks.
4. [ ] Render F1 to F4. Start the app and send wrong values.
5. [ ] Render F5. Start the app without a variable: it must stop and name it.
6. [ ] Render F6. Run the table in `access-cases.ts` against the running app.
7. [ ] Render F7. Test it against a fake issuer and a fake service.
8. [ ] Render F8 and F9.
9. [ ] Add `genara/dockerfile` and `genara/gitlab-ci-yml` to a project. Build the image and start it.
10. [ ] Add your gaps to `KNOWN_GAPS`. An honest entry is fine, a missing one is not.
11. [ ] Go through every plugin the coverage test names in T1. Extend it or list the gap.

### New plugin on top of frameworks

1. [ ] Does the framework offer it already? Then switch it on instead of building it.
2. [ ] List every framework of the catalog. Plan one file for each.
3. [ ] Frameworks in `extends`, each with a closed upper end if you replace its text.
4. [ ] One table of cases, run against a running app per framework.
5. [ ] A service of an unknown framework: a warning, no error, no half-written file.
6. [ ] Does Docker Compose start the project without your server? If not, add the server or a switch for it.

### Change to a plugin

1. [ ] Who reads what you change? Search the other plugins for your plugin id and for the text you change.
2. [ ] Raise the version. Another bundle is a minor. Only another range is a patch.
3. [ ] Raise the range in every plugin that depends on or extends yours.
4. [ ] Is the version still free in the registry? A published version cannot change.
5. [ ] Did a shared file change? Change every copy.

### Before publishing

1. [ ] `bun run typecheck`, `bun run lint` and `bun run test` in the plugin end with exit code 0.
2. [ ] The same in `plugins/catalog-checks`.
3. [ ] No test was skipped. A test that needs Docker, Go or Python skips quietly without it.
4. [ ] You started a rendered app, not only read its files.
5. [ ] The rendered project holds nothing a person has to take out.
6. [ ] Publish a plugin before the ones that depend on it.
7. [ ] Does the genara on npm render it? The catalog job tries every new version (`scripts/check-catalog.ts`) and holds back
   one that fails. A plugin that needs a new manifest field waits until the command line that knows it is on npm.

## When something is broken

| What you see | What to do first |
| --- | --- |
| `expected once: …` while rendering | A plugin replaces a text its base no longer writes. Pin the base to the version before. Then fix the plugin on top |
| `touched … outside its ownedPaths` | Add the path to `ownedPaths` and raise the version |
| A range does not hold | Raise the range in the plugin that names it, not the version of the other one |
| 409 while publishing | The version is taken, or a patch changed the bundle. Raise the minor |
| The catalog job names a plugin as held back | Approve the new command line on npm. Then start the workflow again from the beginning |
| A published version is broken | Set the project back to the version before. Then publish a higher one. The broken one stays as it is |
| Every call gets 401 | Compare `iss` with `AUTH_ISSUER` letter by letter, then `aud` with the name of the app |
| A call gets 403 | The model has no connection from this caller. Add it there, not in the code |
| The app stops at the start | Read the first line of its log. It names the missing variable |
| The Dockerfile fails | Check `contributes.runtime.container` of the framework, not `genara/dockerfile` |
| Two renders differ | Look for a clock, a random value, or a list without a sort |
