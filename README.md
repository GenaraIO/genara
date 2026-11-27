# Genara OSS

**Model your backend once. Generate it with plugins.**

The open-source version of [genara.io](https://genara.io). One program with a visual modeling
UI, an MCP server, an AI assistant and a plugin-based code generator. It runs on your machine,
offline, and keeps everything in one SQLite file and your own project folders.

> **Early preview.** The core loop works: model, render, repeat. Some modules are still being
> built, and the license is not chosen yet. See [Status](#status) before you depend on it.

---

## Why

You describe a system as services, endpoints, data types, tables and workflows. Plugins turn that
description into code for the stack you choose. Change the model, render again, and only the
difference lands in your project. Your hand edits stay.

- **Offline first.** No account, no login, no cloud. One person, one machine.
- **One source of truth.** The model lives in SQLite. The code is a view of it.
- **Your AI gets a real interface.** The MCP server and the assistant edit the same model you see.
- **Plugins, not templates.** Load them from disk or from the public registry. Write your own.

## Quick start

```sh
bun install
bun run build
./dist/genara-oss serve          # http://127.0.0.1:3000
```

Create a project in the browser, add a service, a data type and an endpoint. Switch on a few
plugins, then open **Export** and render the project into its folder.

The first render writes the files. A second render with no model change reports `0 changed`.
Edit a generated file by hand and render again: your lines stay, conflicts land in `*.rej` files.

## What you get

| | |
| --- | --- |
| **Modeling UI** | Services, endpoints, data types and fields, enums, events, processes, cron jobs, databases, tables, collections. Every change is versioned and can be restored. |
| **Render** | The model becomes a specification. Plugins render it into the project folder. Only the difference is written. |
| **Plugins** | Local folders and archives, or the public registry. A local plugin overrides the registry one of the same name. |
| **MCP server** | `http://127.0.0.1:3000/api/mcp`. Streamable HTTP, no login, loopback origins only. |
| **AI assistant** | Works with a local model (Ollama, vLLM) or a remote one. Anything that speaks the OpenAI chat API. |
| **CLI** | The same program: `serve`, `init`, `render`, `publish`, `plugin pack`, `plugin trust`, `plugin dev`. Built to be driven by people and by agents. |

## Connect your AI

**Claude Code, Cursor and other MCP clients:**

```sh
claude mcp add --transport http genara http://127.0.0.1:3000/api/mcp
```

**The built-in assistant:** open the settings, pick a provider and a model, and paste a key if the
provider needs one. The key is written to `~/.genara/model.json` with mode `0600`. The browser
never sees it. The program forwards the chat to your provider and streams the answer back.

Genara OSS is meant for a trusted machine. The key sits on disk in plain text, like an SSH key.

## How it fits together

```mermaid
flowchart LR
  UI[Modeling UI] --> API[/api/*/]
  MCP[MCP clients] --> API
  AI[AI assistant] --> MCP
  CLI[CLI] --> API
  API --> DB[(SQLite)]
  DB --> SPEC[Specification]
  SPEC --> R[Render]
  P[Plugins: disk or registry] --> R
  R --> F[Project folder]
```

One program: a Next.js UI over a NestJS monolith. Every service of the model is a module. Calls
between modules are plain function calls in one process. There is no network between them.

## Commands

```sh
genara serve [--port 3000]      # start the UI
genara init --name my-shop      # create a project and its folder
genara render --project my-shop # render the model into the project folder
genara publish ./plugins        # push local plugins to the registry
genara plugin pack|trust|dev    # build, trust and preview a plugin
genara help [command]           # every option, with examples
```

Add `--json` for machine-readable output. Commands never ask a question when there is no terminal.

## Where things live

| What | Where | Override |
| --- | --- | --- |
| Model database | `~/.genara/data/genara-db.db` | `GENARA_DATA_DIR` |
| Projects | `~/Genara/<project>/` with a `.genara/` folder | `GENARA_PROJECTS_DIR` |
| Model connection, plugin cache | `~/.genara/` | `GENARA_HOME` |
| Plugin registry | `https://registry.genara.io` | `GENARA_REGISTRY_URL` |

## Status

| Part | State |
| --- | --- |
| Projects, services, endpoints, data types, enums, events, processes, cron jobs | Working |
| Databases, tables, collections | Working |
| History and restore | Working |
| Render from the database, plugins from disk and registry | Working |
| MCP server | Working, 78 tools |
| AI assistant and model proxy | Working |
| Workflows, environment variables, rule sets, external tools, search | In progress |
| CLI: sign in to the Genara platform, list and link your projects | In progress |
| Registry plugins ask for trust before they run | Planned |
| Public SDK for plugin authors | Planned |

The UI has not had a full click-through test. Expect rough edges.

## Keep code and contract in step

`genara/CONTRACT.md` is written from the model on every render. To check the code against it,
give `genara/tasks/verify-contract.md` to your coding agent. It answers with a table of what is
`ok`, `missing`, `differs` or `not in contract`. It never edits the contract.

## Develop

Needs [Bun](https://bun.sh) and Node 24.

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
| `prisma/genara-db/` | SQLite schema and migrations |
| `genara/CONTRACT.md` | The model as one Markdown file. Do not edit it by hand. |
| `.genara/spec.json` | The specification this tree was rendered from |

Building from source needs the Genara SDK packages from the monorepo. They will be published
before the first release.

## License

Not chosen yet. `package.json` says `UNLICENSED` until the maintainers decide.
