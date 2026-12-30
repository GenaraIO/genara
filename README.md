<h1 align="center">Genara OSS</h1>

<p align="center">
  <strong>Model your backend offline. Generate it with plugins.</strong><br>
  A local-first modeling studio with a plugin-based code generator and a command line for people and agents.
</p>

<p align="center">
  <img src="docs/images/overview.png" alt="Genara OSS: the project overview of a small pet shop" width="900">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#tutorial-your-first-service">Tutorial</a> ·
  <a href="#connect-your-ai">Connect your AI</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#status">Status</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="https://discord.gg/aaEfuSaCP3">Discord</a>
</p>

> **Early preview.** The core loop works: model, render, repeat. A few parts are still rough.
> Read [Status](#status) before you depend on it.

---

## What is it?

Genara OSS is the local version of [genara.io](https://genara.io). You describe a system:
services, endpoints, functions, data types, tables, and the connections between them. Plugins turn that description into code for
the stack you pick.

You change the model and render again. Only the difference reaches your project, and your hand
edits stay. Everything runs on your machine. There is no account and no cloud.

## Why you might like it

- **One source of truth.** The model lives in one SQLite file. The code is a view of it.
- **Your AI gets a real interface.** The command line reads and edits the same model you see in
  the browser, with `--json` and stable exit codes.
- **Plugins, not templates.** Load them from disk or from the public registry. Write your own.
- **Offline and private.** Your model, your key, your folders. Nothing leaves the machine unless
  you point it at a model provider.
- **Built for people and agents.** Every CLI command has `--json`, fixed exit codes and no
  surprise prompts.

## Quick start

You need Node 24. The command line and the web app are on npm:

```sh
npm install -g @genara-io/cli
genara extension install local-workspace model-editor render-sync
genara studio                    # Genara Studio at http://127.0.0.1:3000
```

`genara help` lists every command; [docs/CLI.md](docs/CLI.md) explains them. Install the package globally and call
`genara`. Do not use `npx genara`: the npm package `genara` is an unrelated program by someone else.
`plugin-authoring` is the extension for writing plugins.

From source you need [Bun](https://bun.sh) as well. In the root of the repository:

```sh
bun install
bun run serve                    # builds the SDK packages, then the web app with hot reload at http://127.0.0.1:3000
bun run genara help              # the command line from source, every extension included
```

Create a project, add a service, a data type and an endpoint. Switch on a few plugins. Then
render it into the project folder, from the **Export** page or from the terminal:

```sh
genara pull                      # in the project's folder; the Export page shows where it is
```

`genara init`, `genara pull` and `genara studio` run from any folder: they find the web app beside the
executable and start it under node when they need the database.

The first pull writes the files. A second pull without a model change says `nothing changed`. Edit
a generated file by hand and pull again: your lines stay. Where both changed the same lines, your version stays too:
`genara conflicts` shows each place, `genara resolve <file>` finishes it.

## See it

<table>
  <tr>
    <td width="50%"><img src="docs/images/workflow.png" alt="Flow canvas"><br><sub><b>Flows.</b> Draw who calls what.</sub></td>
    <td width="50%"><img src="docs/images/data-types.png" alt="Data types"><br><sub><b>Data types.</b> Fields, enums and rule sets.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/endpoints.png" alt="Endpoints"><br><sub><b>Endpoints.</b> Every route of every service.</sub></td>
    <td width="50%"></td>
  </tr>
</table>

## Connect your AI

The command line is the interface for agents. Every command takes `--json`, never asks a question
without a terminal, and ends with a stable exit code. `genara model <noun> <verb>` edits every part of the model
(`genara model services create`, `genara model endpoints list`, ...), `genara model` shows the language of `model.yaml`, `genara model apply` applies a whole one at once,
and `genara status` tells an agent where it stands.

## How it works

```mermaid
flowchart LR
  UI[Modeling UI] --> API["/api/*"]
  CLI[CLI, for people and agents] --> API
  API --> DB[(SQLite)]
  DB --> SPEC[Specification]
  SPEC --> R[Render]
  P["Plugins: disk or registry"] --> R
  R --> F[Project folder]
```

It is one program: a Next.js UI on top of a NestJS monolith. Every service of the model is a
module, and modules call each other as plain functions. There is no network between them.

| What | Where | Override |
| --- | --- | --- |
| Databases: the model, its history, what only this computer knows | `project-db.db`, `history-db.db`, `local-db.db` in `~/.genara/data/` | `GENARA_DATA_DIR` |
| The databases as they were before an update of genara changed them, the newest three | `~/.genara/data/backups/<time>/` | `GENARA_DATA_DIR` |
| Projects made in the UI | `~/Genara/<project>/` with a `.genara/` folder | `GENARA_PROJECTS_DIR` |
| Projects made with `genara init` | `./<project>/` in the current directory | `--folder` |
| Plugin cache, platform login | `~/.genara/` | `GENARA_HOME` |
| Plugin registry | `https://registry.genara.io` | `GENARA_REGISTRY_URL` |

## Install

The command line is a small core plus extensions, each its own npm package for Node 24, like kubectl and its plugins.
`npm install -g @genara-io/cli` installs the core, `genara extension install <name>` adds an extension, and
`genara extension upgrade` brings every one to its latest version. `genara help` lists what is installed;
[docs/CLI.md](docs/CLI.md) has every command.

| Package | Commands |
| --- | --- |
| `@genara-io/cli` | `genara` itself: help, version, status, doctor, completion, `extension`, and the dispatch to the others |
| `@genara-io/local-workspace` | `studio`, `init`, `guide`: the web app and the local database |
| `@genara-io/model-editor` | `model services list`, `model endpoints create`, …, `install`, `uninstall`, `ls`: edit the model of the project folder and its plugins, local or on the platform |
| `@genara-io/render-sync` | `login`, `logout`, `link`, `pull`, `watch`, `conflicts`, `resolve`: render a project into its folder, local or on the Genara platform |
| `@genara-io/plugin-authoring` | `plugin dev`, `plugin publish`, `plugin list`, `plugin show`: plugin authoring |

To install your own build of a checkout instead:

```sh
bun install
bun run build:app && bun scripts/build-cli.ts --local
cd "$(mktemp -d)"
for p in extension-manager local-workspace model-editor render-sync plugin-authoring; do
  npm pack "$OLDPWD/dist/npm/$p"
done
npm install -g ./*.tgz
```

`--local` points the `@genara-io/*` dependencies at the folders of your checkout, so keep the checkout where it is.
Install the packed files, not the folders: npm links a folder instead of installing its dependencies.

`genara plugin dev` and `genara plugin publish` build the plugin program from its folder with Bun. They look
for it on the PATH or in `GENARA_BUN`.

## Tutorial: your first service

This tutorial models a small shop with one service and two endpoints, renders it into NestJS code, and shows that
your own edits survive the next render.

**1. Create a project.** A project is a model plus the folder it renders into.

```sh
mkdir my-shop && cd my-shop
genara init                        # the project my-shop, linked to this folder
```

`genara init` writes `.genara/project.json` with the backend `local`. In this folder and below it every `genara model` command works on my-shop, without `--project`.

**2. Add a service and a data type.**

```sh
genara model services create --name orders --base-url /orders
genara model data-types create --name Order --field item:STRING --field quantity:INTEGER
```

`genara model predefined-data-types list` shows the types a field can have. A field can also have one of your data
types. `'tags:STRING[]?'` is an optional list, `'title:STRING min=1 max=100'` has rules; JSON works as well
(`--fields '{"name":"item","type":"STRING",…}'`).

**3. Add endpoints.** An endpoint names its service and its data types, by name or by id:

```sh
genara model endpoints create --service orders --name create-order --method POST --path /orders --body-datatype-id Order
genara model endpoints create --service orders --name list-orders --method GET --path /orders \
  --response-data-types '200 Order[]'
```

Steps 2 and 3 fit in one file too: `genara model apply shop.yaml` creates or changes every entry it names
([docs/CLI.md](docs/CLI.md#model-apply)).

**4. Pick a plugin.** Plugins decide what code comes out. This one renders each service as a NestJS app:

```sh
genara install genara/nestjs
genara ls                                # the plugins of the project
```

genara loads the plugin from the public registry at `registry.genara.io`; that needs no account. The plugin store in
Genara Studio shows every plugin there is.

**5. Render.**

```sh
genara pull            # writes services/orders/… into the project of this folder
```

A second pull without a model change says `nothing changed`. `genara watch` pulls again on every change of the model,
from the terminal, the studio or an agent.

**6. Edit the code, change the model, pull again.** Write your own code into a generated file, for example a
method in `services/orders/src/orders/orders.service.ts`. Then change the model and pull:

```sh
genara model endpoints create --service orders --name cancel-order --method DELETE --path /orders/:id
genara pull
```

The new endpoint is in the controller and has a method in the service to fill in, and your method is still there. When the model and your edit change the
same lines, your version stays; `genara conflicts` shows both and `genara resolve` takes the ones you want from the render.

**7. See it in the browser.**

```sh
genara studio                      # Genara Studio at http://127.0.0.1:3000
```

The studio and the command line edit the same database, so what you did above shows up there.

**8. Let an agent drive it.** Every command takes `--json` for machine-readable output, never asks a question
without a terminal, and ends with a fixed exit code (see [docs/CLI.md](docs/CLI.md)). `genara <command> --help`
shows the options and examples of each command. [skills/genara/SKILL.md](skills/genara/SKILL.md) is an
[Agent Skill](https://agentskills.io) that walks an agent through a build; `genara guide` prints it. `genara init` and
`genara link` offer to add a short skill to your project, so that Claude Code and other agents find the guide by
themselves. `genara guide --install` adds it later.

**9. Work with the Genara platform.** With an account on [genara.io](https://genara.io) you model in the browser and
pull the code into a folder:

```sh
genara login                       # sign in through the browser
genara link                        # pick the platform project for this folder
genara pull                        # pull its render once; `genara watch` keeps pulling
genara model services list         # edit the linked project from the terminal
```

## The command line

```sh
genara studio [--port 3000]       # start the UI
genara init my-shop              # create a project and its folder
genara pull                      # render the model of this folder into it; genara watch keeps doing it
genara link                      # pick a project of the Genara platform with the arrow keys
genara login --pat <token>       # sign in to the Genara platform
genara plugin publish --scan ./plugins  # push every plugin below ./plugins to the registry
genara plugin dev                # render a spec with the plugin of this folder, on every change
genara plugin list [search]      # the plugins of the catalog
genara plugin show genara/helm   # what one does and the options it takes
genara guide [--install]         # how a coding agent builds with Genara; --install adds a skill to the project
genara help [command]            # every option, with examples
```

Add `--json` for machine-readable output and `--yes` to accept every confirmation. Commands never
ask a question when there is no terminal. See [docs/CLI.md](docs/CLI.md) for the exit codes.

## Status

| Part | State |
| --- | --- |
| Projects, services, endpoints, functions, data types, enums, events, cron jobs | Working |
| Databases, tables, collections | Working |
| Connections (all access), flows, actors, workloads | Working |
| Environment variables, rule sets, external tools, search | Working |
| History and restore | Working |
| Render from the database, plugins from disk and registry | Working; reading the registry needs no login |
| CLI: `genara model <noun> <verb>` with list, get, create, update, delete for projects, services, endpoints and twelve more resources | Working, local and on the Genara platform |
| CLI: `pull`, `watch` | Working, local and on the Genara platform (`login`, `link`) |
| Registry plugins ask for trust before they run | Planned |
| Public SDK for plugin authors | `@genara-io/plugin-sdk` on npm; the newest version is in `packages/` |
| Plugins: 36 under `plugins/`, each with its tests | Working; `cd plugins && bun test` |
| Export in the web app: renders into the project folder, as `genara pull` does; no ZIP | Working |

The UI has been opened in a real browser, but not clicked through end to end. Expect rough edges.
Some texts still come from the hosted product.

## Keep code and contract in step

`genara/CONTRACT.md` is written from the model on every render. To check the code against it,
give `genara/tasks/verify-contract.md` to your coding agent. It answers with a table of what is
`ok`, `missing`, `differs` or `not in contract`. It never edits the contract.

## Contributing

Bug reports, ideas and plugins are welcome. Questions, help and talk about what you build:
join us on [Discord](https://discord.gg/aaEfuSaCP3). The best first steps:

- Run the quick start and tell us where it broke.
- Write a plugin for a stack you know and publish it.
- Pick a module marked *Planned* above.

Please keep comments in English and short, and write a test for every change. A contributing
guide will follow with the first release.

## Develop

```sh
bun install
bun run test         # builds the SDK packages, then core, command line and service tests and the frontend's
bun run serve        # builds the SDK packages, then the dev server with hot reload
bun run genara help  # the command line from source
bun run build        # the frontend's Next.js app, then every command line package into dist/npm/
```

| Path | What it is |
| --- | --- |
| `packages/core/` | The business logic the local app and the platform share: data access, the modeling API (`src/server/api/`, one module per part of the model), history, spec import and export, render, sync, plugin loading |
| `packages/frontend/` | The web app (Next.js): the UI routes and the `/api/*` entrance, which runs `packages/core` and the Nest services in the same process |
| `packages/cli-kit/` | What the command line programs share: discovery of the extensions, output, errors, the platform client, the commander setup |
| `services/genara-oss/` | The Nest services (project-service, history-service, plugin-service, local-service, ui-service), rendered by genara/nestjs, with the Prisma schemas and clients |
| `services/extension-manager*/` | The command line, rendered by genara/commander from the model: `cli` (`genara`, the dispatcher), the extensions `render-sync`, `local-workspace`, `plugin-authoring`, and the REST client `model-editor` (`genara model`, local or on the platform). Your code is in `src/handlers/`, `src/setup.ts` and the files beside them |
| `databases/` | One folder each for `project-db`, `history-db` and `local-db`: SQLite migrations, applied at startup. A `genara-db.db` from before the split is taken over once and stays as a backup |
| `genara/CONTRACT.md` | The model as one Markdown file. Do not edit it by hand. |
| `.genara/spec.json` | The specification this tree was rendered from |
| `.genara/render/` | The rendered files before formatting: the base the next sync formats and diffs against. A cache, git-ignored by `.genara/.gitignore` |
| `plugins/` | The 36 plugins Genara ships: the stack this tree is rendered with, and the examples for plugin authors |
| `packages/` | Beside the three above: the SDK packages and `genarajs`, the template engine the nestjs and swagger plugins use |

This repository is modeled in Genara and rendered with its own plugins: the services, the Nest modules, the command
line programs and the docs under `genara/` come from `.genara/spec.json`. The model lives in the platform project
genara-oss, which `.genara/project.json` links this folder to. To change the structure, change the model and render;
code in handlers, `setup.ts` and every file the plugins do not own stays yours:

```sh
bun run genara model services list                                          # with access to the platform project
bun run genara pull                                                         # its render, after a change of the model
bun run genara render --spec .genara/spec.json --plugins ./plugins --into . # the same render with the plugins of this checkout
```

Without access to the platform project, `bun run genara init --from-spec .genara/spec.json --folder ../genara-model`
makes a local copy to try a change on, with ids of its own.

The SDK packages live beside the app in this repository and are built first by `bun run build`:

| Path | What it is |
| --- | --- |
| `packages/declaration` | `@genara-io/declaration`: model declarations, constraints and language profiles. |
| `packages/plugin-sdk` | `@genara-io/plugin-sdk`: the plugin SDK. [Writing a plugin](packages/plugin-sdk/AUTHORING.md), [plugin guide](docs/PLUGIN-GUIDE.md). |
| `packages/engine` | `@genara-io/engine`: the generation kernel and plugin loader the hosts run. |
| `packages/plugin-testing` | `@genara-io/plugin-testing`: the test harness and `MINI_SPEC`. |
| `packages/model` | `@genara-io/model`: the project specification, schemas and types. |

Each of them is on npm under its name.
