# Genara command line

`genara` is a small core. Each command comes from an extension, an executable `genara-<word>` on the PATH,
the way kubectl runs its plugins. Install only the extensions you need:

| Package | Commands |
| --- | --- |
| `@genara-io/cli` | `genara` itself: `help`, `extension list`, and the dispatch to the extensions |
| `@genara-io/render-sync` | `login`, `link`, `run`, `watch`, `publish`: the Genara platform |
| `@genara-io/local-workspace` | `studio`, `init`: the web app and the local database |
| `@genara-io/model-editor` | `model <noun> <verb>` on the project of the folder: `model services list`, `model endpoints create`, ... (a local project needs local-workspace, a platform project `genara login`) |
| `@genara-io/plugin-authoring` | `render`, `publish`, `plugin dev`, `plugin list`: plugin authoring |

```sh
npm install -g @genara-io/cli         # the core, once
genara extension install render-sync  # then only what you need: render-sync, local-workspace, model-editor, plugin-authoring
genara extension list --all           # what is installed, where, and what is not
genara extension upgrade              # every official extension to its latest version
genara extension uninstall model
```

`extension install` runs npm, or bun when genara itself was installed with bun (`GENARA_PACKAGE_MANAGER=npm|bun`
decides instead). It also takes any npm package that brings `genara-<word>` executables. A command whose extension is
missing names the install command; in a terminal it offers to install it right away. `genara <a> <b> ...` runs `genara-<a>-<b>`
when there is one, else `genara-<a>` with `<b> ...`, so anyone can add a command by putting an executable
`genara-<word>` on the PATH. From a checkout, `bun run genara <command>` runs the extensions from source.

Every command works for people and for scripts or AI agents.
The command never asks a question when there is no terminal. It ends with an exit code instead.

## Versions

genara has one version: the core and the official extensions are built and released together.
`genara version` (or `--version`, `-v`) prints it and the version of every installed extension; an official
extension of another version is marked, and `genara extension upgrade` brings it in step. `--json` gives the same as data.

Releasing: `bun scripts/cli-version.ts 0.3.0` sets the version in every command line service, `bun scripts/build-cli.ts`
refuses to build when they differ. While the version starts with 0, a minor step may break, a patch only fixes.
Tag the release `cli-v0.3.0`.

## Global options

These options work on every command.

| Option | Effect |
| --- | --- |
| `--json` | The result is JSON on stdout. An error is one JSON line on stderr. |
| `--yes` | Accept every confirmation. |
| `--quiet` | Print no progress lines. Lists you asked for still print. |
| `--no-color` | Plain text. `NO_COLOR` does the same. Colour is only used in a terminal. |
| `--help`, `-h` | Show help for the command. |

The commands that edit a model (`genara model <noun> <verb>`) print the answer short,
like `kubectl get`: a list as a table with name, id, a few telling fields and the age; one entry as its set fields,
with nested lists as tables. `--details` prints the whole answer as YAML, `--json` as JSON.

Options take `--name value` or `--name=value`.
An option the command does not know is refused, with the nearest name as a hint.
An unknown command names the nearest command.

## Help

```sh
genara help                 # the installed extensions with their commands, the missing ones, exit codes
genara help plugin dev      # purpose, arguments, every option, examples, exit codes
genara link --help          # the same
```

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success. |
| 1 | General error. Read the message and the hint. |
| 2 | Wrong usage: unknown command or option, missing argument, or a question without a terminal. |
| 3 | Not signed in, or the token was refused. |
| 4 | Conflict: a merge wrote a `.rej` file. |
| 5 | Network or registry not reachable. |

## Errors

Without `--json` the error is two lines on stderr: `genara: <message>` and `hint: <next step>`.
With `--json` it is one line on stderr. The `code` is stable. The `message` is for people.

```json
{"error":{"code":"not_logged_in","message":"not logged in","hint":"Run `genara login`, or set GENARA_PAT to a personal access token."}}
```

An invalid input names each failing field by its path, with the reason:

```text
genara: POST /project-service/library/tables answered 400: ERR_TABLE_INVALID: columns.0.id: Invalid input: expected string, received undefined; columns.0.type: Invalid option: expected one of "text"|"uuid"|…
genara: spec.json: services.<id>.name: Invalid input: expected string, received number
```

The first line is a refused `genara model` call. The second is a spec file that `genara render --spec` checks before it renders.

Codes you may meet: `usage`, `unknown_command`, `unknown_option`, `missing_value`, `no_terminal`,
`not_logged_in`, `not_linked`, `not_found`, `conflict`, `network`, `http_error`, `render_failed`,
`publish_failed`, `cancelled`, `declined`, `error`.

## Commands

### studio

From `@genara-io/local-workspace`, which carries the built web app.

Starts Genara Studio, the web app, on `127.0.0.1` and opens it in the browser once it answers. `BROWSER=none` keeps the browser closed.

```sh
genara studio
genara studio --port 4000
```

Options: `--port <n>` (default 3000, or `PORT`), `--host <address>` (default `127.0.0.1`, or `HOST`).

In a project folder (or below one) the web app opens on that folder's project:

| `.genara/project.json` | What the web app shows |
| --- | --- |
| `backend: local` | the local project; one the local database lacks (a cloned repository) is created from `.genara/spec.json`, every id kept |
| `backend: cloud` | a copy of the platform project from `.genara/spec.json`, as the last `genara run` pulled it; refreshed when that file changed. Edit the platform project with `genara model`: changes in the web app stay in the local copy and are replaced at the next refresh |

A local render (the export of the web app, `genara render --project`) links its folder: a folder without
`.genara/project.json` gets one with `backend: local`.

### init

Creates a local project in the database and writes its pointer file into the folder.
In a terminal it asks for what the command line leaves out, the default already typed in, to keep with Enter or edit: the project name
(the folder's name) and the folder (`.`, or `./<name>` when the current folder belongs to a project already),
then shows what it will create and asks `Create it? [Y/n]`.
With `--yes`, `--json` or without a terminal it asks nothing: the folder is `.` or `--folder`, the name its folder's.
`GENARA_PROJECTS_DIR` applies only to projects made in the web app.

```sh
genara init                              # asks
genara init shop --folder ~/work/shop --json
```

Agent: the JSON result has `id`, `name`, `slug` and `folder`.

### login

Signs in to the Genara platform. The login is stored in `~/.genara/credentials.json`.
`GENARA_HOME` moves the folder. The platform address is `https://app.genara.io`.
`GENARA_API_BASE` or the first argument changes it.

```sh
genara login                              # opens the browser, needs a terminal
genara login --password                   # e-mail and password, see below
genara login --pat genara_pat_abc...      # personal access token, no terminal needed
genara login --logout                     # remove the stored login
```

Agent: do not run `login`. Set `GENARA_PAT` in the environment instead.
A set `GENARA_PAT` wins over the stored file. `login --logout` cannot remove it.
Put the platform address before `--pat`, for example `genara login https://example.test --pat <token>`.
Without a value, `--pat` reads `GENARA_PAT`.
`--password` reads `GENARA_EMAIL` and `GENARA_PASSWORD` when they are set. Otherwise it asks, and needs a terminal.

### link

Binds the current directory to a project on the platform.
The binding is written to `.genara/project.json`. `run` and `watch` read it.

```sh
genara link                      # list your projects, choose with the arrow keys
genara link --list               # list only
genara link --list --json        # list as JSON
genara link shop                 # bind a slug or an id, no question
genara link shop svc-1 svc-2     # sync only these services
```

The picker needs a terminal.
Use the arrow keys and Enter. Type to filter. Press Esc, Ctrl-C, or `q` on an empty filter to quit.
Without a terminal and without a project, `link` ends with exit code 2.

Agent: run `genara link --list --json`, then `genara link <slug>`.
The list is `{"linked":false,"projects":[{"id","name","slug"}]}`.
A bound project answers `{"linked":true,"projectId","slug","name","serviceIds"}`.

### run

Pulls the current render of the linked project once and writes it into this directory.
Your own edits stay. A clash becomes a `.rej` file next to the file.

```sh
genara run
genara run --json
```

Exit code 4 means a `.rej` file was written. The JSON result has
`changed`, `written`, `deleted`, `merged` and `conflicts`.

#### Formatting

`run` formats each synced code file with the Prettier or Biome that a `package.json` declares.
The formatter must be installed there. Without a formatter, files stay as rendered.
`.genara/render/` keeps the unformatted render. The next sync compares against it, so formatting causes no `.rej`.
It is a cache: genara writes `.genara/.gitignore` with `render/` when it creates `.genara/`, and the platform sends the
old render of every file it changes, so a fresh clone without it syncs the same.

To use another formatter, list it in `.genara/project.json`:

```json
{
  "projectId": "…",
  "format": [
    { "files": "**/*.py", "command": ["ruff", "format", "--stdin-filename", "{file}", "-"] },
    { "files": "**/*.go", "command": ["gofmt"] }
  ]
}
```

- `files` is a glob over the path from the project root. The first match wins, before Prettier and Biome.
- `command` is the program and its arguments. It runs from the project root, without a shell.
- The command reads the file on stdin and prints the formatted text on stdout.
- `{file}` in an argument becomes the file's path from the project root.
- A command that fails leaves the file unformatted, and `run` prints a hint.
- `genara link` keeps the list.

The commands run on your machine with your rights. `run` and `watch` therefore ask once before
they run them. The answer is stored per machine. A changed list asks again.
`--yes` allows without a question. Without a terminal or with `--json`, `run` skips the commands and prints a hint.
On Windows, `command` must name an `.exe`; a `.cmd` shim such as `npx` does not start without a shell.

### watch

Runs once, then again at each change of the specification, until Ctrl-C.
With `--json` it prints one JSON line per pull: `{"event":"pull","changed":...}`.

A failed sync runs again until it goes through: after the wait a `429` asks for, otherwise after 5 s,
then double that, up to 2 min. A new change in the meantime replaces the retry. Until the sync goes
through, each failure line says `stale since HH:MM:SS`.

```sh
genara watch
```

### render

Renders a project, or a specification file, with plugins on disk. It needs no network.

```sh
genara render
genara render --project shop
genara render --project shop --plan --json
genara render --spec spec.json --plugins ./plugins --out ./out
genara render --spec spec.json --plugins ./plugins --into ./app
```

Without options it renders the local project of the folder it runs in (or below), as `--project` would.
`--project` renders a local project into its folder and keeps your edits.
`--plan` shows what would change and writes nothing.
A `.rej` file left by an earlier render keeps every later one in conflict (exit 4) until it is merged and deleted.
`--spec` needs `--out` (an empty directory) or `--into` (an existing folder).
The file is checked against the specification schema first. A file that fails renders nothing and names every failing field.
`--services <ids>` limits the render. It repeats or takes commas.

Every run reads the model, or the `--spec` file, anew. A change made with `genara model` or in the file is in the next render.
There is no cache to clear.
`.genara/spec.json` is the record of the last render, not the model: `genara render` does not read edits to it.
It compares the next render against this file, so leave it as the render wrote it.

A render into a folder (`--project`, `--into`, or none) lists each changed file and ends with its counts:

```text
  written   services/books/src/books.controller.ts
  merged    services/books/src/main.ts (your edits kept)
summary: 12 created, 2 updated, 0 deleted, 1 merged, 0 conflict(s), 30 unchanged
plugins: genara/nestjs 30 file(s), 10 changed; genara/prisma 4 file(s), 4 changed
```

- `updated` counts the files that existed before; `merged` is the part of them that kept your edits.
- `unchanged` counts the rendered files this render did not touch.
- `plugins` counts per plugin the files it renders and how many of them this render changed, deleted or left in conflict.
- With `--json` the same counts are the field `summary`:
  `{"created","updated","deleted","merged","conflicts","unchanged","plugins":{"<plugin>":{"files","changed"}}}`,
  next to the lists `written`, `deleted`, `merged` and `conflicts`.
- With `--plan` the line starts `summary (--plan, nothing written):`.

The compiled program starts its web app under `node` for one render, on a free local port.
Plugin code on disk needs `node` to find its packages. `node` must be on the PATH.

### publish

Builds the plugin of a folder and publishes its version unless the registry has it. A plugin is a folder with a
`plugin.json` genara accepts; the manifest names the plugin, the folder's name says nothing.

```sh
genara publish                  # the plugin of this folder
genara publish ./zod            # the plugin of that folder
genara publish --scan ./plugins # every plugin below the folder; node_modules, dist and hidden folders are skipped
genara publish --pat <token>    # with a personal access token instead of the login
```

Without a `plugin.json` in the folder it stops and points to `--scan`. With `--scan` a `plugin.json` genara refuses
is listed as skipped, with the reason, and the folders of a plugin are not searched further.

The registry is `GENARA_REGISTRY_URL`, by default `https://registry.genara.io`. It takes the credentials of
`genara login`; `--pat` or `GENARA_REGISTRY_TOKEN` (a personal access token) win when set, for CI. Without any
credentials, in a terminal, it runs `genara login` first (the browser login, from render-sync); a session that ran out
gets one more login. Without a terminal, or with `--json`, it stops with exit code 3 instead.
Without any credentials the catalog and the plugin downloads still work: they go to `/public`, which
lists only public plugins and allows a limited number of calls per minute and address.
Exit code 5 means the registry is not reachable.

When `icon` or `iconDark` in `plugin.json` names a PNG in the plugin folder, the file goes along with the plugin.
genara checks it first as the registry does and stops with the registry's code:

- `ERR_ICON_MISSING`: the file is not there.
- `ERR_ICON_TYPE`: the file is no PNG. SVG is refused, because an SVG can carry script.
- `ERR_ICON_TOO_LARGE`: more than 100 KB, or more than 1024 px a side.
- `ERR_ICON_TOO_SMALL`: less than 128 px a side.
- `ERR_ICON_NOT_SQUARE`: the picture is not square.
- `ERR_ICON_MALFORMED`: the PNG cannot be read.

A published version keeps its icon; a new icon needs a new version.

### plugin dev

Serves a live preview of a declarative plugin. Stop with Ctrl-C.

```sh
genara plugin dev ./my-plugin --with ../base --port 4321
```

### Resources: `model <noun> <verb>`

Every part of a project's model as a command, local or on the platform. The commands are rendered from the REST
endpoints of `project-service` and `history-service` in the model of Genara OSS (genara/commander): the noun is the last
part of the path, the verb comes from the endpoint's name. `genara model --help` lists the nouns, `genara model <noun> --help`
its verbs, and `genara model <noun> <verb> --help` the options.

```sh
genara model projects list
genara model services create --project shop --name orders --base-url /orders
genara model services list --project shop
genara model endpoints create --project shop --service <id> --name "List orders" --method GET --path /orders
genara model data-types create --project shop --name Order --fields '[{"name":"id","type":"STRING","isRequired":true,"isArray":false}]'
genara model services update <id> --project shop --description "the orders"
genara model services can-delete <id> --project shop
genara model services delete <id> --project shop --cascade --plan <planHash of can-delete>
```

- `--project <slug|id>` names the project; without it the command takes the project this folder is
  linked to (`.genara/project.json`). `projects` needs none.
- `endpoints` and `processes` belong to a service: `--service <id>`.
- Each modeled field of a body is an option; a JSON field takes JSON, or `@file` with it. A body without
  modeled fields is `--data <json>`.
- The answer is printed as the API gives it, as JSON. A refused call names the API's code and the refused fields.
- `delete` stops when something still points at the record (exit code 4). `can-delete` lists what and answers a
  `planHash`; `delete --cascade --plan <planHash>` deletes the record with everything listed, and only with that
  list: when the project changed in between, the command stops again.

`genara model schema <part>` prints the JSON Schema of one part of the model, as the specification holds it:
field names, types, required fields and allowed values. It works offline and needs no project.

```sh
genara model schema              # the parts: services, endpoints, data-types, fields, tables, databases …
genara model schema tables       # one table: columns (id, name, type, primaryKey …), foreignKeys, indexes
```

- A part kept by id answers the schema of one entry. The schema comes from the spec library `@genara-io/model`.
- It is also the format of `.genara/spec.json` and of a file for `genara render --spec`.
- A create command takes the same field names. The server sets ids, the project and the timestamps.
- Data types take their fields inline (`--fields`); one field is `genara model schema fields`.

`genara model` works on the project folder it runs in, or the nearest one above, as git finds its repository:
`.genara/project.json` names the project and its backend.

| backend | written by | where the calls go |
| --- | --- | --- |
| `local` | `genara init` | the local database, through `genara studio api`, a hidden command of local-workspace that answers one JSON request per line |
| `cloud` | `genara link` in a folder without a project | the project service of the platform, with the login of `genara login` |

`genara link` in a folder with a local project keeps it local and names the platform project in `cloud`: `genara run`
pulls the renders of that one. `--backend local|cloud` sends one command elsewhere, `--project` names another project;
outside a project folder a command needs both. A project.json without `backend` predates it and is read as `cloud`.

## Environment

| Variable | Meaning |
| --- | --- |
| `GENARA_PAT` | Personal access token for the platform. Wins over the stored login. |
| `GENARA_API_BASE` | Address of the platform. Default `https://app.genara.io`. |
| `GENARA_HOME` | Folder for the login, plugin cache and trust list. Default `~/.genara`. |
| `GENARA_DATA_DIR` | Folder of the database. |
| `GENARA_PROJECTS_DIR` | Folder for projects made in the web app. `init` uses the current directory. |
| `GENARA_REGISTRY_URL`, `GENARA_REGISTRY_TOKEN` | Plugin registry and its token; without the token the login credentials apply. |
| `GENARA_EMAIL`, `GENARA_PASSWORD` | Used by `login --password`. |
| `NO_COLOR` | Plain text. |

For a local platform stack, `GENARA_AUTH_URL`, `GENARA_PROJECT_URL`, `GENARA_CODEGEN_URL`
and `GENARA_PLUGIN_URL` point each backend at its own address.
