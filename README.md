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

Genara OSS is the open-source version of [genara.io](https://genara.io). You describe a system:
services, endpoints, data types, tables, workflows. Plugins turn that description into code for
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

You need [Bun](https://bun.sh) and Node 24. Run from the root of the repository, which builds the SDK
packages first and then this app:

```sh
bun install
bun run serve                    # http://127.0.0.1:3000, the web app with hot reload
bun run genara help              # the command line from source, every extension included
```

Create a project, add a service, a data type and an endpoint. Switch on a few plugins. Then
render it into the project folder, from the **Export** page or from the terminal:

```sh
genara render --project my-shop --plugins ./plugins
```

The examples call the program `genara`. Put a link or an alias with that name on your PATH.
The program runs from any folder: `genara init`, `genara render` and `genara studio` find the web app beside the
executable and start it under node when they need the database.

The first render writes the files. A second render without a model change says `unchanged`. Edit
a generated file by hand and render again: your lines stay, and a clash lands in a `*.rej` file.

## See it

<table>
  <tr>
    <td width="50%"><img src="docs/images/workflow.png" alt="Workflow canvas"><br><sub><b>Workflows.</b> Draw who calls what.</sub></td>
    <td width="50%"><img src="docs/images/data-types.png" alt="Data types"><br><sub><b>Data types.</b> Fields, enums and rule sets.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/endpoints.png" alt="Endpoints"><br><sub><b>Endpoints.</b> Every route of every service.</sub></td>
    <td width="50%"></td>
  </tr>
</table>

## Connect your AI

The command line is the interface for agents. Every command takes `--json`, never asks a question
without a terminal, and ends with a stable exit code. Commands for each part of the model
(`genara service`, `genara endpoint`, `genara data-type`, ...) are the next step; until then an
agent drives the model through the studio's REST routes under `/api/*`.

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
| Model database | `~/.genara/data/genara-db.db` | `GENARA_DATA_DIR` |
| Projects made in the UI | `~/Genara/<project>/` with a `.genara/` folder | `GENARA_PROJECTS_DIR` |
| Projects made with `genara init` | `./<project>/` in the current directory | `--folder` |
| Plugin cache, platform login | `~/.genara/` | `GENARA_HOME` |
| Plugin registry | `https://registry.genara.io` | `GENARA_REGISTRY_URL` |

## Install from npm

The command line is a small core plus extensions, each its own package for Node 24, like kubectl and its
plugins. Install the parts you need:

```sh
npm install -g @genara-io/cli         # genara: help, the installer, and the dispatch to the extensions
genara extension install local-workspace    # studio, init: the web app and the local database
genara extension install model-editor-local # services list, endpoints create, ...: edit local projects
genara extension install render-sync        # login, link, run, watch: the renders of a platform project
genara extension install model-editor-cloud # cloud services list, ...: edit platform projects
genara extension install plugin-authoring   # render, publish, plugin dev|pack|trust: plugin authoring
```

`genara help` lists what is installed and the install line of what is not; [docs/CLI.md](docs/CLI.md) has every
command. Rendering with a plugin folder, `genara publish` and `genara plugin pack` build the plugin program with
Bun; they look for it on the PATH or in `GENARA_BUN`. `genara plugin dev` runs under Bun only.

`bun run build` builds the web app and every package into `dist/npm/<service>`. From this checkout, before a release
is on npm, pack and install them:

```sh
bun run build:app && bun scripts/build-cli.ts --local
cd "$(mktemp -d)" && for p in extension-manager local-workspace model-editor-local; do npm pack "$OLDPWD/dist/npm/$p"; done
npm install -g ./*.tgz
```

`--local` points the `@genara-io/*` dependencies at the workspace folders. Install the packed files, not the
folders: npm links a folder instead of installing its dependencies.

## The command line

```sh
genara studio [--port 3000]       # start the UI
genara init my-shop              # create a project and its folder
genara render --project my-shop  # render the model into the project folder
genara link                      # pick a project of the Genara platform with the arrow keys
genara login --pat <token>       # sign in to the Genara platform
genara publish --scan ./plugins  # push every plugin below ./plugins to the registry
genara plugin pack|trust|dev     # build, trust and preview a plugin
genara help [command]            # every option, with examples
```

Add `--json` for machine-readable output and `--yes` to accept every confirmation. Commands never
ask a question when there is no terminal. See [docs/CLI.md](docs/CLI.md) for the exit codes.

## Status

| Part | State |
| --- | --- |
| Projects, services, endpoints, data types, enums, events, processes, cron jobs | Working |
| Databases, tables, collections | Working |
| Workflows and access rules | Working |
| Environment variables, rule sets, external tools, search | Working |
| History and restore | Working |
| Render from the database, plugins from disk and registry | Working; reading the registry needs no login |
| CLI: `genara <noun> <verb>` with list, get, create, update, delete for projects, services, endpoints and twelve more resources | Working, against the local database |
| CLI: `login`, `link`, `run`, `watch` against the Genara platform | Working, tested against a fake server only |
| Registry plugins ask for trust before they run | Planned |
| Public SDK for plugin authors | In this repository under `packages/`, not on npm yet |
| Plugins: 36 under `plugins/`, each with its tests | Working; `cd plugins && bun test` |
| ZIP download of a render | Planned |

The UI has been opened in a real browser, but not clicked through end to end. Expect rough edges.
Some texts still come from the hosted product, for example on the export page.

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
bun run prisma:generate
bun run test         # core, command line and service tests, then the frontend's
bun run serve        # dev server with hot reload
bun run genara help  # the command line from source
bun run build        # the frontend's Next.js app, then every command line package into dist/npm/
```

| Path | What it is |
| --- | --- |
| `packages/core/` | The business logic the local app and the platform share: data access, the modeling API (`src/server/api/`, one module per part of the model), history, spec import and export, render, sync, plugin loading |
| `packages/frontend/` | The web app (Next.js): the UI routes and the `/api/*` entrance, which runs `packages/core` and the Nest services in the same process |
| `packages/cli-kit/` | What the command line programs share: discovery of the extensions, output, errors, the platform client, the commander setup |
| `services/genara-oss/` | The Nest services (project-service, history-service, plugin-service, ui-service), rendered by genara/nestjs, with the Prisma schema and client |
| `services/extension-manager*/` | The command line, rendered by genara/commander from the model: `cli` (`genara`, the dispatcher), the extensions `render-sync`, `local-workspace`, `plugin-authoring`, and the REST clients `model-editor-local` and `model-editor-cloud`. Your code is in `src/handlers/`, `src/setup.ts` and the files beside them |
| `databases/genara-db/` | SQLite migrations, applied at startup |
| `genara/CONTRACT.md` | The model as one Markdown file. Do not edit it by hand. |
| `.genara/spec.json` | The specification this tree was rendered from |
| `.genara/render/` | The rendered files before formatting: the base the next sync formats and diffs against. A cache, git-ignored by `.genara/.gitignore` |
| `plugins/` | The 36 plugins Genara ships: the stack this tree is rendered with, and the examples for plugin authors |
| `packages/` | Beside the three above: the SDK packages and `genarajs`, the template engine the nestjs and swagger plugins use |

This repository is modeled in Genara and rendered with its own plugins: the services, the Nest modules, the command
line programs and the docs under `genara/` come from `.genara/spec.json`. To change the structure, change the model and
render; code in handlers, `setup.ts` and every file the plugins do not own stays yours:

```sh
bun run genara init --from-spec .genara/spec.json         # once: the model as a local project, every id kept
bun run genara services list                              # edit it with the CLI, or in the web app (bun run serve)
bun run genara render --project genara-oss --plugins ./plugins
```

The SDK packages live beside the app in this repository and are built first by `bun run build`:

| Path | What it is |
| --- | --- |
| `packages/declaration` | `@genara-io/declaration`: model declarations, constraints and language profiles. |
| `packages/plugin-sdk` | `@genara-io/plugin-sdk`: the plugin SDK. [Writing a plugin](packages/plugin-sdk/AUTHORING.md). |
| `packages/engine` | `@genara-io/engine`: the generation kernel and plugin loader the hosts run. |
| `packages/plugin-testing` | `@genara-io/plugin-testing`: the test harness and `MINI_SPEC`. |
| `packages/model` | `@genara-io/model`: the project specification, schemas and types. |

They will be published to npm before the first release.

## License

[Sustainable Use License](LICENSE.md), Version 1.0, the fair-code license n8n publishes. You may use and
modify Genara for your own internal business purposes or for non-commercial or personal use. Selling it,
hosting it for others or building a paid product on it needs a commercial license from Genara ([genara.io](https://genara.io)).
