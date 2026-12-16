<h1 align="center">Genara OSS</h1>

<p align="center">
  <strong>Model your backend offline. Generate it with plugins.</strong><br>
  A local-first modeling studio with an MCP server, an AI assistant and a plugin-based code generator.
</p>

<p align="center">
  <img src="docs/images/overview.png" alt="Genara OSS: the project overview of a small pet shop" width="900">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#connect-your-ai">Connect your AI</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#status">Status</a> ·
  <a href="#contributing">Contributing</a>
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
- **Your AI gets a real interface.** Claude Code, Cursor and the built-in assistant edit the same
  model you see in the browser.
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
bun run build
./dist/genara-oss serve          # http://127.0.0.1:3000
```

Create a project, add a service, a data type and an endpoint. Switch on a few plugins. Then
render it into the project folder, from the **Export** page or from the terminal:

```sh
genara render --project my-shop --plugins ./plugins
```

The examples call the program `genara`. Put a link or an alias with that name on your PATH.
The program runs from any folder: `genara init`, `genara render` and `genara serve` find the web app beside the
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
    <td width="50%"><img src="docs/images/assistant.png" alt="AI assistant"><br><sub><b>Assistant.</b> Reads and edits your model.</sub></td>
  </tr>
</table>

## Connect your AI

**Claude Code, Cursor and other MCP clients.** One line:

```sh
claude mcp add --transport http genara http://127.0.0.1:3000/api/mcp
```

The server offers 78 tools to read and change the model. It needs no login and accepts only
loopback origins.

**The built-in assistant.** Open the settings, pick a provider and a model, and paste a key if the
provider needs one. It works with a local model (Ollama, vLLM) or a remote one. Anything that
speaks the OpenAI chat API will do.

The key is written to `~/.genara/model.json` with mode `0600`. The browser never sees it. The
program forwards the chat to your provider and streams the answer back.

Genara OSS is meant for a trusted machine. The key sits on disk in plain text, like an SSH key.

## How it works

```mermaid
flowchart LR
  UI[Modeling UI] --> API["/api/*"]
  MCP[MCP clients] --> API
  AI[AI assistant] --> MCP
  CLI[CLI] --> API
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
| Projects made in the UI or over MCP | `~/Genara/<project>/` with a `.genara/` folder | `GENARA_PROJECTS_DIR` |
| Projects made with `genara init` | `./<project>/` in the current directory | `--folder` |
| Model connection, plugin cache | `~/.genara/` | `GENARA_HOME` |
| Plugin registry | `https://registry.genara.io` | `GENARA_REGISTRY_URL` |

## Install from npm

Two packages, both for Node 24, no Bun needed on your machine:

```sh
npm install -g @genara-io/cli      # the command line: genara
npm install -g @genara-io/studio   # the web app: genara-studio, and what `genara init`, `render --project` and `serve` start
```

`genara publish`, `genara plugin pack` and `genara render` with a plugin folder build the plugin program with
Bun; they look for it on the PATH or in `GENARA_BUN`. `genara plugin dev` runs under Bun only.
Both packages are built with `bun run build && bun run build:npm` into `dist/npm/`.

From this checkout, before the packages are on npm, install them globally as links into `dist/npm/`:

```sh
bun run build && bun run build:npm --local
npm install -g ./dist/npm/studio ./dist/npm/cli
```

`--local` points the `@genara-io/*` dependencies at the workspace folders, and npm links a folder outside a
project instead of copying it, so a rebuild is live at once. `bun install -g` does not work here: it links the
workspace packages but not their own dependencies.

## The command line

```sh
genara serve [--port 3000]       # start the UI
genara init my-shop              # create a project and its folder
genara render --project my-shop  # render the model into the project folder
genara link                      # pick a project of the Genara platform with the arrow keys
genara login --pat <token>       # sign in to the Genara platform
genara publish ./plugins         # push local plugins to the registry
genara plugin pack|trust|dev     # build, trust and preview a plugin
genara mcp                       # the MCP server on stdio, for Claude Code, Cursor and other clients
genara tool list                 # every MCP tool as a command: tool <name> --help, tool <name> --field value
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
| Render from the database, plugins from disk and registry | Working; the registry needs `genara login` or `GENARA_REGISTRY_TOKEN` |
| MCP server, 78 tools; `genara mcp` on stdio and `genara tool` from the shell | Working |
| AI assistant and model proxy | Working |
| CLI: `login`, `link`, `run`, `watch` against the Genara platform | Working, tested against a fake server only |
| Registry plugins ask for trust before they run | Planned |
| Public SDK for plugin authors | Planned |
| ZIP download of a render | Planned |

The UI has been opened in a real browser, but not clicked through end to end. Expect rough edges.
Some texts still come from the hosted product, for example on the export page.

## Keep code and contract in step

`genara/CONTRACT.md` is written from the model on every render. To check the code against it,
give `genara/tasks/verify-contract.md` to your coding agent. It answers with a table of what is
`ok`, `missing`, `differs` or `not in contract`. It never edits the contract.

## Contributing

Bug reports, ideas and plugins are welcome. The best first steps:

- Run the quick start and tell us where it broke.
- Write a plugin for a stack you know and publish it.
- Pick a module marked *Planned* above.

Please keep comments in English and short, and write a test for every change. A contributing
guide will follow with the first release.

## Develop

```sh
bun install
bun run prisma:generate
bun test src
bun run serve        # dev server with hot reload
bun run build        # Next.js app plus one executable in dist/
```

| Path | What it is |
| --- | --- |
| `src/app/` | The UI routes and the `/api/*` entrance |
| `src/server/api/` | One module per part of the model, on the database |
| `lib/` | Data access, history, spec export, render, MCP, CLI |
| `prisma/genara-db/` | Prisma schema and client of the SQLite database |
| `databases/genara-db/` | SQLite migrations, applied at startup |
| `genara/CONTRACT.md` | The model as one Markdown file. Do not edit it by hand. |
| `.genara/spec.json` | The specification this tree was rendered from |
| `.genara/render/` | The rendered files before formatting: the base the next sync formats and diffs against |

The SDK packages live beside the app in this repository and are built first by `bun run build`:

| Path | What it is |
| --- | --- |
| `packages/sdk` | `@genara-io/sdk`: the plugin SDK. [Writing a plugin](packages/sdk/AUTHORING.md). |
| `packages/sdk-spec` | `@genara-io/sdk-spec`: the project specification, schemas and types. |
| `packages/mcp-core` | `@genara-io/mcp-core`: the MCP tools behind one backend interface. |

They will be published to npm before the first release.

## License

[Sustainable Use License](LICENSE.md), Version 1.0, the fair-code license n8n publishes. You may use and
modify Genara for your own internal business purposes or for non-commercial or personal use. Selling it,
hosting it for others or building a paid product on it needs a commercial license from Genara ([genara.io](https://genara.io)).
