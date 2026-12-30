# Genara command line

`genara` is a small core. Each command comes from an extension, an executable `genara-<word>` on the PATH,
the way kubectl runs its plugins. Install only the extensions you need:

| Package | Commands |
| --- | --- |
| `@genara-io/cli` | `genara` itself: `help`, `guide`, `version`, `status`, `doctor`, `completion`, `extension list`, and the dispatch to the extensions |
| `@genara-io/render-sync` | `login`, `logout`, `link`, `pull`, `diff`, `watch`, `conflicts`, `resolve`: render a project into its folder, local or on the Genara platform |
| `@genara-io/local-workspace` | `studio`, `init`: the web app and the local database |
| `@genara-io/model-editor` | `model <noun> <verb>` on the project of the folder: `model services list`, `model endpoints create`, ... (a local project needs local-workspace, a platform project `genara login`) |
| `@genara-io/plugin-authoring` | `plugin dev`, `plugin publish`, `plugin list`, `plugin show`: plugin authoring |

```sh
npm install -g @genara-io/cli         # the core, once; then call `genara`, never `npx genara` (an unrelated npm package)
genara extension install render-sync  # then only what you need: render-sync, local-workspace, model-editor, plugin-authoring
genara extension list --all           # what is installed, where, and what is not
genara extension upgrade              # every official extension to its latest version
genara extension uninstall model
```

`extension install` runs npm, or bun when genara itself was installed with bun (`GENARA_PACKAGE_MANAGER=npm|bun`
decides instead). With npm it installs into the prefix genara itself lives in, so a second genara under another
`--prefix` keeps its own extensions. It also takes any npm package that brings `genara-<word>` executables. A command whose extension is
missing names the install command; in a terminal it offers to install it right away. `genara <a> <b> ...` runs `genara-<a>-<b>`
when there is one, else `genara-<a>` with `<b> ...`, so anyone can add a command by putting an executable
`genara-<word>` on the PATH. From a checkout, `bun run genara <command>` runs the extensions from source.

Every command works for people and for scripts or AI agents.
The command never asks a question when there is no terminal. It ends with an exit code instead.

## Versions

genara has one version: the core and the official extensions are built and released together.
`genara version` (or `--version`, `-v`) prints it and the version of every installed extension; an official
extension of another version is marked, and `genara extension upgrade` brings it in step. `--json` gives the same as data.

Releasing: a push to main is enough. The workflow `npm-publish.yml` builds the command line and compares it with the
newest version on npm (`scripts/cli-release.ts`); when the program changed, it stages the next patch (0.3.0, then
0.3.1), and a maintainer approves it on npmjs.com. A new minor or major is set by hand, `bun scripts/cli-version.ts 0.4.0`
in every command line service, and goes out as it is. While the version starts with 0, a minor step may break, a patch
only fixes. A version that waits for its approval holds back the next one. The command line bundles the libraries of
this repository (`packages/*`), so it never waits for one of them on npm. Only `plugin-authoring` and `local-workspace`
depend on the packages plugins load at run time (`@genara-io/plugin-sdk`, `@genara-io/model` and the like); approve those
first when a run stages both.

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
| 4 | Conflict: your edit and the render changed the same lines; see `genara conflicts`. |
| 5 | Network or registry not reachable. |
| 6 | Not an error: `genara pull --dry-run` found something a pull would change. |

## Errors

Without `--json` the error is two lines on stderr: `genara: <message>` and `hint: <next step>`.
With `--json` it is one line on stderr. The `code` is stable. The `message` is for people.

```json
{"error":{"code":"not_logged_in","message":"not logged in","hint":"Run `genara login`, or set GENARA_PAT to a personal access token."}}
```

An invalid input names each failing field by its path, with the reason:

```text
genara: the input was refused: columns.0.id, columns.0.type (400 ERR_TABLE_INVALID: columns.0.id: Invalid input: expected string, received undefined; columns.0.type: Invalid option: expected one of "text"|"uuid"|…)
hint: The help of the command shows each option with an example (`--help`). `genara model schema tables` shows its fields and allowed values.
genara: spec.json: services.<id>.name: Invalid input: expected string, received number
```

The first two lines are a refused `genara model` call. `genara model apply` puts the entry of the file in front
(`data-types Order: …`). The last line is a spec file that `genara plugin dev --spec` checks before it renders.

Codes you may meet: `usage`, `unknown_command`, `unknown_option`, `missing_value`, `no_terminal`,
`not_logged_in`, `not_linked`, `not_found`, `conflict`, `network`, `http_error`, `render_failed`,
`publish_failed`, `cancelled`, `declined`, `error`.

## Commands

### status, doctor, completion

From the core, `@genara-io/cli`.

```sh
genara status                 # who is signed in, the project of this folder and where its model lives (also: whoami)
genara doctor                 # node, bun, the extensions and their versions, the login; exit 1 when something is to fix
eval "$(genara completion zsh)"   # or bash; put it into ~/.zshrc or ~/.bashrc
```

`status` reads the files of this machine and calls nobody. The completion offers the installed commands, then the
commands and options of each extension, from its help.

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
| `backend: local` | the local project. One the local database lacks (a cloned repository) is created from `.genara/spec.json` as a copy with ids of its own, and `.genara/project.json` then names the copy |
| `backend: cloud` | the project on the platform, `app.genara.io/project/<owner>/<slug>`, in the browser (with `genara login`; else the platform's list of projects). The local web app starts all the same, for the local projects |

A project lives in the local database or on the platform, never in both, and nothing syncs between them. A copy from
one to the other is a project of its own: `genara init --from-spec <spec.json> --folder <new folder>` makes a local one
from a platform project's `.genara/spec.json`, with new ids. The other way is a move: [`genara link`](#link) in the
folder of a local project.

A local render (the export of the web app, `genara pull` of a local project) links its folder: a folder without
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
genara init shop-copy --folder ../shop-copy --from-spec .genara/spec.json   # a local copy, ids of its own
```

`--from-spec` creates the project from a specification file as a copy: every id is new, and the references inside the
copy follow. The folder must be new or empty; a folder holds one project.

At the end it asks whether to add the skill for coding agents ([guide](#guide)); `--yes` adds it.

Agent: the JSON result has `id`, `name`, `slug` and `folder`.

### guide

From the core, `@genara-io/cli`. Prints [skills/genara/SKILL.md](../skills/genara/SKILL.md), the Agent Skill that walks a
coding agent through a build. The text is part of the program, so it works in any folder.

```sh
genara guide
genara guide --install       # a skill for this project, so that agents find the guide by themselves
```

`--install` writes a short skill to `.claude/skills/genara/SKILL.md` and `.agents/skills/genara/SKILL.md` of the project.
It sends a coding agent to `genara guide`, so it stays true when genara is upgraded. Commit both files, and they work for
the whole team. A file that is there with other content stays as it is. Outside a project the command ends with an error.

`genara init` and the picker of `genara link` ask whether to add the skill, and `--yes` adds it. When they cannot ask, and
after `genara link <project>`, a line names the command instead. With `--json` that line is left out.

### login

Signs in to the Genara platform. The login is stored in `~/.genara/credentials.json`.
`GENARA_HOME` moves the folder. The platform address is `https://app.genara.io`.
`GENARA_API_BASE` or the first argument changes it.

```sh
genara login                              # opens the browser, needs a terminal
genara login --password                   # e-mail and password, see below
genara login --pat genara_pat_abc...      # personal access token, no terminal needed
genara logout                             # remove the stored login (genara login --logout)
```

Agent: do not run `login`. Set `GENARA_PAT` in the environment instead.
A set `GENARA_PAT` wins over the stored file. `login --logout` cannot remove it.
Put the platform address before `--pat`, for example `genara login https://example.test --pat <token>`.
Without a value, `--pat` reads `GENARA_PAT`.
`--password` reads `GENARA_EMAIL` and `GENARA_PASSWORD` when they are set. Otherwise it asks, and needs a terminal.

### link

Binds the current directory to a project on the platform.
The binding is written to `.genara/project.json`. `pull` and `watch` read it.

```sh
genara link                      # list your projects, choose with the arrow keys
genara link --list               # list only
genara link --list --json        # list as JSON
genara link shop                 # bind a slug or an id, no question
genara link shop svc-1 svc-2     # sync only these services
```

In the folder of a local project, `link` offers to move that project to the platform:

```sh
genara link                                        # shows what will happen, asks Move it? [Y/n]
genara link --move                                 # moves it without a question, for scripts and agents
genara link --move --organization acme --slug shop # owned by an organization, with a slug of your choice
```

- The platform gets a new project with ids of its own. The folder is linked to it, and the files stay as they are.
- The local project goes to the trash with its history. `genara model projects restore --backend local --project <id>` brings it
  back, with a folder of its own.
- Plain values of environment variables go along. Values of secret and file variables are never stored in a project; enter them on
  the platform.
- `link` refuses the move while the model has changes that are not in the folder (run `genara pull` first), and when an installed
  plugin is not published in that version.
- When the platform refuses the project, nothing local changes. It takes up to 8 MB.
- A token needs the scope `project-service:write`.

The picker needs a terminal. After it, `link` asks whether to add the skill for coding agents ([guide](#guide)).
Use the arrow keys and Enter. Type to filter. Press Esc, Ctrl-C, or `q` on an empty filter to quit.
Without a terminal and without a project, `link` ends with exit code 2.

Agent: run `genara link --list --json`, then `genara link <slug>`.
The list is `{"linked":false,"projects":[{"id","name","slug"}]}`.
A bound project answers `{"linked":true,"projectId","slug","name","serviceIds"}`; after a move, `moved` holds `url`, `localProjectId` and `written` (counts).

### pull

Renders the linked project once and writes it into its folder (the one with `.genara/project.json`, here or above).
Your own edits stay, and each line the render changed is put in on its own, wherever that line stands in your file now:
imports you sorted stay sorted. In a line you edited, only the names the render changed are replaced. Where both changed
the same name, the file keeps your version and the place stays open: see
[conflicts and resolve](#conflicts-and-resolve). (Before CLI 0.4 this was `genara run`, which still works.)

- A new line goes behind the line that is in front of it in the render.
- A line that is in the file more than once is found by its neighbours.
- A name counts as a whole: `1.2.3` and `./orders` are never changed by half.
- A block the render removes stays, as a conflict, when you wrote into it.

The backend comes from `.genara/project.json`. A cloud project renders on the platform; a local one renders from the
local database, through the extension local-workspace. Either way the output, the JSON and the exit codes are the same.

```sh
genara pull
genara pull --dry-run
genara pull --json
```

`--dry-run` shows what the pull would do: each file that would be added, written, deleted or merged, with how many lines
would change, and each place where your edit and the render would meet. It writes only its warnings, into
`.genara/dry-run.log`: no `.rej`, and `.genara/spec.json` stays. The diffs are in the JSON of `--json`. The exit code is
0 when the files fit the model and 6 when a pull would change something or meet a conflict. The JSON result has `dryRun` and `diffs` (`path`, `clash`, `diff`) as well.

Exit code 4 means that a place is open. One left by an earlier pull keeps every later one in conflict until it is
resolved. The JSON result has `changed`, `written`, `deleted`, `merged`, `conflicts`, `methods` and `changes`.

`pull` prints one line per file: `new`, or how many lines came and went. The warnings about the model and what the plugins
said are in `.genara/pull.log`; `pull` points to it only when it has warnings. Each pull writes it anew, and git ignores it.
The changed lines are in the files, `git diff` shows them. In JSON that is `log` and `changes`, per file `path`, `added`
and `removed`.

```text
  new       databases/shop/migrations/2_discount/migration.sql
  written   services/shop/src/dto/order.dto.ts +2
  merged    services/shop/src/orders/orders.service.ts +4 -1 (your edits kept)
3 changed
1 warning to read: .genara/pull.log
```

At the end `pull` names the work it leaves to you: the new methods without logic, and those you wrote whose parameters,
answer or calls the model changed. In JSON that is `methods`, per file `path`, `added` and `changed`.

```text
next: write the logic of the new methods
  services/shop/src/orders/orders.service.ts: payOrder, cancelOrder
next: look at these methods, the model changed what they take, return or call
  services/shop/src/carts/carts.service.ts: createCart
```

`.genara/spec.json` is the record of the last pull, not the model: edits to it are not read. The next pull compares
against it, so leave it as the pull wrote it.

#### Formatting

`pull` formats each synced code file with the Prettier or Biome that a `package.json` declares.
The formatter must be installed there. Without a formatter, files stay as rendered.
Each pull gets the old render of every file it changes and formats it the same way, so formatting causes no `.rej`.
Nothing of it is kept in the folder.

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
- A command that fails leaves the file unformatted, and `pull` prints a hint.
- `genara link` keeps the list.

The commands run on your machine with your rights. `pull` and `watch` therefore ask once before
they run them. The answer is stored per machine. A changed list asks again.
`--yes` allows without a question. Without a terminal or with `--json`, `pull` skips the commands and prints a hint.
On Windows, `command` must name an `.exe`; a `.cmd` shim such as `npx` does not start without a shell.

### diff

`diff` names what is written by hand: the methods you changed in the files of the render, the files of the render that are
gone, and your own files with their length. The rest follows from the model.

```
$ genara diff
services/library/src/loans/loans.service.ts
  returnLoan +12 -1

your own files
  start.sh 12 lines

the changed lines of one: genara diff <file or folder>
34 files are as Genara wrote them
```

`genara diff <file or folder>` shows only that, with the changed lines. When the names of a whole project take more than
300 lines, each folder has one. The code is compared with what the last pull rendered, made again from `.genara/spec.json`
with the plugins of that time, so a change of the model since then does not show. Nothing is written. What `.gitignore`
names is left out. `--json` has `edited` (`path`, `added`, `removed`, `methods`), `deleted`, `own` and `same`.

### conflicts and resolve

`conflicts` shows each open place: what the render changed there, and as a diff what taking it does to your file.
`resolve` finishes them, all at once or place by place. Neither asks a question, so an agent can use them as well.

```sh
genara conflicts                                 # all files; name one to see only that
genara resolve <file> --take 1,3                 # take these places from the render, the others stay open
genara resolve <file> --take 2 --mine            # take one, keep your version of the rest
genara resolve <file> --theirs                   # take every place
genara resolve <file> --mine                     # keep your file, also after merging it by hand
```

The places are kept in `<file>.rej`, a patch from your file to the render that `patch -p1` and `git apply` read too. It goes
when nothing is open. If your file has changed at a place since, `resolve` writes nothing and says which one it is.

### watch

Pulls once, then again at each change of the specification, until Ctrl-C. It follows the change stream of the project:
the platform's for a cloud project, the local database's for a local one (`genara studio changes`, from
local-workspace). A local stream announces a change of the project from any process: the web app, `genara model`, an
agent. Changes that come in a burst become one pull.
With `--json` it prints one JSON line per pull: `{"event":"pull","changed":...}`.

A failed sync runs again until it goes through: after the wait a `429` asks for, otherwise after 5 s,
then double that, up to 2 min. A new change in the meantime replaces the retry. Until the sync goes
through, each failure line says `stale since HH:MM:SS`.

```sh
genara watch
```

### install, uninstall, ls

The plugins of the project, as npm handles the packages of one. A plugin is in the specification and renders, or it is
not. These commands come with the `model-editor` extension and work on the project of the folder, local or on the
platform.

```sh
genara install genara/nestjs                              # the latest version, with the plugins it depends on
genara install genara/nestjs@0.13.0 --services orders     # a version, and the services it renders
genara install genara/prisma --databases shop
genara install genara/nats --events OrderPlaced           # the broker of an event
genara install genara/helm --config '{"replicas":2}'       # options; genara plugin show genara/helm lists them
genara uninstall genara/swagger                           # with its settings and the plugins that build on it
genara ls                                                 # what the project has installed
```

`install` on an installed plugin changes it: the version and the options named now, the rest stays. Further options:
`--cron-jobs`, `--tools`, `--service-config`, `--project`.

A plugin applies to the services, databases, events, cron jobs or tools it is given. A new one gets every element it can
take. `--services` and the other flags name them instead. Each flag replaces the whole list of its kind.
`genara plugin list` shows the catalog.

`uninstall` deletes the settings too: installed again, the plugin starts from the defaults. The answer names the plugins
removed with it in `alsoDisabled`.

### plugin show

Prints what a plugin does and every option it takes, each with its values, its default and what it changes, and the
`genara install` line that sets one. It reads the registry and needs no login.

```sh
genara plugin show genara/helm
genara plugin show helm --json       # the options as JSON; a name alone means genara/<name>
```

### plugin publish

Builds the plugin of a folder and publishes its version unless the registry has it. A plugin is a folder with a
`plugin.json` genara accepts; the manifest names the plugin, the folder's name says nothing.

```sh
genara plugin publish                  # the plugin of this folder
genara plugin publish ./zod            # the plugin of that folder
genara plugin publish --scan ./plugins # every plugin below the folder; node_modules, dist and hidden folders are skipped
genara plugin publish --pat <token>    # with a personal access token instead of the login
```

`genara publish` is the old name; it still works for one version.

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

The plugins of this repository carry `assets/icon.png` and `assets/icon-dark.png`. `bun scripts/plugin-icons.ts` draws
them for a plugin whose `icon` still names a built-in mark (a simple-icons slug or a lucide name) and points its manifest
at the two files. Raise the plugin's version with it, so the catalog workflow publishes the pictures.

A published version keeps its icon; a new icon needs a new version.

#### Trusted publishing from CI

A CI job can publish without a stored token. The job hands its OIDC identity token to the CLI as
`GENARA_OIDC_TOKEN`. The CLI trades it at `POST /oidc/token` for a publish token that lasts 15 minutes.
The request body is `{ "token": "<identity token>", "namespace": "<namespace>" }`. Both fields are required.
`GENARA_REGISTRY_TOKEN` wins when both are set.

- The namespace owner first registers the CI project as trusted publisher. It names the repository
  (`owner/repository` or `group/project`), the pipeline file and the branch (default `refs/heads/main`, protected).
- The registry looks up the IDs of a public repository and checks those, so a rename changes nothing.
  A private repository goes by its name until the first run. Without a run the entry expires after 48 hours.
- The namespace is the part of the plugin ID before the name, such as `genara` for `genara/zod`. Only its own
  publishers count. The CLI reads it from `plugin.json`.
- One job publishes to one namespace. Plugins of a second namespace need a job of their own.
- Only GitHub Actions and gitlab.com work, only on their hosted runners.
- The token audience is the registry host, `registry.genara.io`.
- The publish token may only publish. Reads go to `/public`, so only listed plugins count as already published.
- After the uploads the CLI ends the publish token at `POST /oidc/token/revoke`. If that fails, the token runs out after 15 minutes.

GitLab CI, on gitlab.com:

```yaml
publish-plugins:
  image: node:24
  rules:
    - if: $CI_COMMIT_BRANCH == "main"
  id_tokens:
    GENARA_OIDC_TOKEN:
      aud: registry.genara.io
  script:
    - npm install -g @genara-io/cli
    - genara extension install plugin-authoring
    - genara plugin publish --scan ./plugins
```

GitHub Actions: give the job `permissions: id-token: write` and fetch the token for audience
`registry.genara.io` (`core.getIDToken('registry.genara.io')` in `actions/github-script`). Pass it as
`GENARA_OIDC_TOKEN`.

### plugin dev

Renders a specification with the plugins in development, and again on every change to them or to the specification,
until Ctrl-C. It is for working on a plugin; a project's own code comes with `genara pull` and `genara watch`.

```sh
genara plugin dev                                  # the plugin of this folder, the spec of its project, into ./out
genara plugin dev ./my-plugin ../base --out ./out  # two plugins in development
genara plugin dev --spec spec.json --once --json   # render once, for agents and CI
```

- The plugin folders (default `.`): each one plugin or a folder of plugins. A plugin of them replaces the one the
  specification pins under its name, whatever version it pins. A plugin the specification does not name does not
  render, and the output says so. The other plugins come from the local plugins (local-workspace), then the registry.
- `--spec <file>`: the specification, by default `.genara/spec.json` of the project of this folder (written by its last
  pull). The file is checked against the specification schema first. `genara model schema spec` shows the format.
- `--out <dir>`: the output, by default `./out`, written fresh on each render: afterwards it holds exactly that render,
  and edits there are lost. A file `.genara-dev` marks it. A folder with other files and without that mark is refused.
  A failed render leaves the last good one in place.
- Each render prints what the plugins said (warnings once, then their log lines under their name), the files that are
  `new`, `changed` or `removed`, then a count. With `--json` each render is one JSON line, `{"event":"render",...}`,
  with `created`, `changed`, `removed`, `files`, `logs`, `errors` and `warnings`.
- A declarative plugin (one with a `modelDeclaration`) also gets a preview page on `--port` (default 4000), which
  reloads as you edit. A manifest kept as code is rebuilt before each render (`bun run manifest`).
- `--once` renders once and exits: 0 when it rendered, 1 when it failed (code `render_failed`). `genara render` is the old name of
  `genara plugin dev --once`; it still works for one version.
- Under `node`, plugin folders are built with `bun` first, so `bun` must be on the PATH (or in `GENARA_BUN`).

### Resources: `model <noun> <verb>`

Every part of a project's model as a command, local or on the platform. The commands are rendered from the REST
endpoints of `project-service` and `history-service` in the model of Genara OSS (genara/commander): the noun is the last
part of the path, the verb comes from the endpoint's name. `genara model --help` lists the nouns, `genara model <noun> --help`
its verbs, and `genara model <noun> <verb> --help` the options. In the singular, `genara model endpoint --help` explains how
a line of that kind is written, without the rest of the language.

```sh
genara model projects list
genara model services create --project shop --name orders --base-url /orders
genara model services list --project shop
genara model endpoints create --project shop --service orders --name "List orders" --method GET --path /orders
genara model data-types create --project shop --name Order --fields '[{"name":"id","type":"STRING","isRequired":true,"isArray":false}]'
genara model data-types create --name Basket --field item:STRING --field 'tags:STRING[]?' --field pet:Pet
genara model services update orders --project shop --description "the orders"
genara model services can-delete orders --project shop
genara model services delete orders --project shop          # asks before it takes what uses it along
genara model services delete orders --project shop --yes    # the same without the question
```

- `--project <slug|id>` names the project; without it the command takes the project this folder is
  linked to (`.genara/project.json`). `projects` needs none.
- `endpoints` belong to a service: `--service <name or id>`. A function names its service the same way
  (`functions create --service billing`), and `functions list --service billing` lists only its own.
- Where an id is asked for, the name works too (services, data types, databases, enums, events, flows, functions,
  actors, workloads and the other named entries); a name two entries share is refused with their ids.
- `model search order` looks for order in the names (the same as `--q order`).
- `--fields` takes a field in short as well: `name:TYPE`, `[]` after the type for a list, `?` for an optional field
  (`tags:STRING[]?`); `--field` is the same option. The type is a built-in type or the name or id of a data type.
- Each modeled field of a body is an option; a JSON field takes JSON, or `@file` with it. A body without
  modeled fields is `--data <json>`.
- A refused call says what is wrong and what to run next; the API's code and the refused fields follow in parentheses.
- `delete` of a record something still points at lists what, and asks in a terminal whether to delete them together;
  `--yes` answers yes. Without a terminal and without `--yes` it stops (exit code 4). For scripts: `can-delete` answers
  a `planHash`, and `delete --cascade --plan <planHash>` deletes the record with exactly that list: when the project
  changed in between, the command stops again.

#### The language of the model

`genara model` prints the model's language as a grammar with an example for every kind, then what the project has and what
it still lacks, each with the command that adds it. One line is a command, or an entry of a file:

```sh
genara model add service orders /
genara model add resource order 'customerId:STRING ref=customers filter' 'note:STRING? max=200'
genara model connect World orders                # a service stands for all its endpoints and functions
genara model connect reports shop read
genara model disconnect World orders
genara model delete endpoint GET /orders/:id
genara model show                                # the model as such lines, a file apply takes
genara model apply model.yaml                    # add:, connect:, disconnect: and delete: hold the lines
```

- `add` changes a thing that is there: a type, table or enum then has what the line says and no more. An endpoint is found by its
  method and path and keeps its name.
- `connect` needs no flow. Where a service and a database share a name, the service calls and the database is called.
- `delete` takes the connections of a thing along. While a type, table or endpoint still uses it, it is refused.
- `disconnect` and `delete` in a file run last; what is gone already counts as unchanged. What a file does not name stays.
- `show` leaves out what a line cannot say in full (a base type, a description of a field) and names it in a comment.
- In a shell a word with a space, `?`, `[` or `]` needs quotes; in the file it does not.

#### model impact

`genara model impact <thing>` says what a change of one thing reaches, before it is made. It writes nothing.

```
$ genara model impact Loan
Loan (type)
  types      Member (loans)
  endpoints  library:POST /loans (body, 201)
  callers    shop:POST /checkout calls library:POST /loans
  indirect   library:GET /members uses Member
             reports:GET /usage calls shop:POST /checkout
```

- First what names the thing, with the place in brackets. Then `callers`: what calls the thing or one of those. `indirect` is
  everything behind. A thing stands once, at the place nearest to the change.
- Every kind works: a type, enum, rule set, table, collection, endpoint, function, event, cron job, database, tool, actor, variable or
  service. A name two things share is refused with a line for each: `genara model impact table orders`.
- Of a table the model only knows who works with its database, so all of those are named and nothing behind them.
- A long line ends in `and 12 more`; `--json` lists every one, with the reason of each.

#### model connections

A connection is the only thing that grants access: a caller (an endpoint, function, event, cron job or actor) to what it
calls, reads or writes. A flow is a view that draws connections; it grants nothing. A workload runs services together
in one app, and a call between them stays in the process.

```sh
genara model functions create --service billing --name createInvoice --input-data-type-id Order --output-data-type-id Invoice
genara model connections 'POST /orders' createInvoice --flow checkout      # a --flow no flow has is made: created flow "checkout"
genara model connections createInvoice shop --access readwrite --flow checkout
genara model connections World 'GET /books' --flow browse                  # public
genara model connections 'Signed in' 'GET /orders'                         # anyone signed in
genara model actors create --name admin                                    # a role
genara model connections admin orders                                      # every endpoint and function orders has now
genara model connections list --unflowed                                   # what no flow draws yet
genara model connections list --of createInvoice --flow checkout
genara model connections delete 'POST /orders' createInvoice               # asks before it takes it off its flows
genara model connections delete admin orders --yes
genara model flows add checkout World 'POST /orders'                       # made when new, then drawn
genara model flows remove checkout World 'POST /orders'                    # off the flow; the access stays
genara model workloads create --name shop --services orders billing
```

- An end is an id, an endpoint as `'GET /books'` (or `'shop:GET /books'` where two services have it), or the name of a
  function, event, cron job, database, tool or actor; `stripe#charges` is one endpoint of the tool stripe. A name two
  elements share is refused with each kind, name and id.
- A service stands for every endpoint and function it has now, as caller or as callee, also for `delete`. `--all` says that the
  service is meant where an element has its name.
- `--access read|readwrite` goes with a database; a connection that exists is only raised.
- An endpoint is closed until a connection lets a caller in; one from `World` makes it public.
- `World` (anyone) and `Signed in` (anyone signed in) come with every project; other actors are roles.

#### model apply

`genara model apply shop.yaml` (or `-f shop.yaml`; `model.yaml` when none is named) creates or changes a whole model in one
call. The file holds the lines above, or the longer form that follows, or both. It is YAML or JSON: each
resource a key (`services`, `data-types` or `dataTypes`, `tables`, `endpoints`, `functions`, `connections` …) with a list
of entries. An entry that exists by its name is changed, the others are created; what is referred to comes before what
refers to it, whatever the order in the file. Names work where ids are asked for. A refused entry does not stop the
others: the error at the end names every one. `--plan` shows what would be made, connected or deleted and what is there
already, and writes nothing; whether a thing that is there changes, only applying tells.

Below each entry that was there stands what differs in it, `-` as it was and `+` as it is:

```
$ genara model apply
  updated  type BookInput
    - title:STRING min=1
    + title:STRING min=1 max=200
  updated  table loans
    due_at is now due_date, the rows stay
2 applied, 21 unchanged
```

A column with a new name is a new column, and the rows of the old one go. `from=<old name>` says that it is the same:
`due_date:timestamptz from=due_at`, or `dueDate:DATE from=dueAt` in a resource. The migration then keeps the rows. When one
column goes and one of the same type comes, apply asks for it; it still helps until the next pull. Afterwards `from=` says
nothing more and may stay or go.

In `--json` an entry has its `line` when it is new (up to ten entries), else `differences` and `hint`.

When a type, enum, rule set, endpoint, function or event changes or goes, apply names who calls it, directly and behind
that (`indirect:`). Their code was written against what it was before. `--json` has them under `affected`. Actors are left out.

```yaml
services:
  - name: orders
    baseUrl: /orders
    callers: [World]
    flow: ordering
databases:
  - name: shop
    kind: relational
    services: [orders]
tables:
  - name: customers
    columns: [id:uuid pk, email:text unique]
  - name: orders
    columns: [id:uuid pk, customer_id:uuid ref=customers, 'note:text?']
data-types:
  - name: Order
    fields: [id:STRING, total:DOUBLE min=0, 'items:Item[]']
  - name: Item
    fields: [sku:STRING pattern=^[A-Z]+$, 'note:STRING?']
endpoints:
  - {name: List orders, method: GET, path: /orders, response: '200 Order[]'}
  - {name: Place order, method: POST, path: /orders, body: Order, response: 201 Order}
```

- `resources`: a thing that is stored and served over HTTP, written once; see below.
- `callers` says who may call: `World` (anyone), `Signed in`, an actor, or an element such as `'POST /orders'`. On a service
  it holds for each of its endpoints in the file, on a resource or an endpoint for that one; `callers: []` keeps one closed.
  Without callers an endpoint is closed.
- `databases`: `services` names the services whose endpoints and functions read and write it. Each gets its connection.
- `functions`: `input` and `output` name data types, `callers` what calls it (`['POST /orders']`).
- `connections`: every other access, as `{from: 'POST /orders', to: stripe, flow: ordering}`; `access: read` toward a database.
- `flow` names the flow the connections of an entry are drawn on, made when it is new. A resource has one of its own name, and
  the endpoints below its path share it and its callers; a `flow` on the service is for the others.
- `callers`, `services` and `connections` only add connections. A line under `disconnect` takes one away.
- `workloads`: `services` lists the services that run as one process.
- `tables`: a column is `name:type`, `?` for nullable, then `pk`, `unique`, `ref=<table>` (a foreign key to its primary
  key, or `ref=<table>.<column>`), `on-delete=cascade` (or `set-null`, `restrict`, `no-action`; without it a row that is
  referred to cannot be deleted, and an optional reference is emptied) `default=<value>` (SQL; a bare word on a `text` column is quoted) or `from=<old name>`. A column as an object takes the same words as keys.
- `data-types`: a field is `name:TYPE`, `[]` for a list, `?` for optional, then rules: `min` and `max` (the length of a
  text, the value of a number, the items of a list), `format=email`, `nullable`, `pattern=…` as the last one, and the
  constraints of `genara model schema fields`. An unknown rule is refused. The line says all of the field: a rule,
  `nullable` or an enum it no longer names is taken off. Its description and rule set stay.
- `enums`: `values: [open, paid]`; a field takes the enum as its type (`status:OrderStatus`), a column stays `text`.
- `endpoints`: `body`, `params`, `query`, `headers` and `form` name data types; `response` is a status with a data type
  (`201 Order`, `200 Order[]`, `204`), `responses` a list of them. A `:name` in the path needs no data type.
- `service` and `database` name what an entry belongs to; they may be left out when there is exactly one.

A resource stands for its table, its data types and its endpoints. They are written out before the file is applied, so the
model holds only those and every plugin reads them as before:

```yaml
resources:
  - name: article            # singular: the table articles, /articles and /articles/:id
    fields:
      - title:STRING min=1 max=100
      - authorId:STRING ref=authors on-delete=cascade filter
      - state:ArticleState default=draft readonly
      - comments:INTEGER computed
    unique: [authorId, title]
    list: page
```

- It gives `ArticleInput`, `ArticleUpdate`, `Article`, `ArticleFilter` (for a filter or a page) and `ArticlePage`, and the endpoints `create article`,
  `list articles`, `get article`, `update article` (PATCH) and `delete article`. `without: [update]` leaves some out.
- A field is one of a data type, followed by `unique`, `ref=<table>`, `on-delete=…`, `default=<value>`, `from=<old name>`, `filter` (the list can
  be filtered by it), `fixed` (an update cannot change it), `readonly` (the service sets it) or `computed` (in the answer, no
  column). A `pattern=` comes last. A list is no column: give it a table of its own.
- The list answers an array; with `list: page` it answers `{ items, total }` and takes `limit` and `offset`.
- `callers` and `flow` are those of its endpoints.
- `path` replaces the plural of the name; `service` and `database` are needed when there is more than one.
- An entry of the file with the name of a generated one replaces it, an endpoint also by its method and path.

With `genara/nestjs` and `genara/prisma` the methods of these endpoints are written as well. `genara/prisma` reads the model alone, so endpoints and tables written one by one get them too.

The commands take the same lines: `--columns 'id:uuid pk'`, `--fields 'title:STRING min=1'`,
`--response-data-types '201 Order'`.

A change replaces what the entry gives: the fields of a data type are its whole list.

`genara model schema <part>` prints the JSON Schema of one part of the model, as the specification holds it:
field names, types, required fields and allowed values. It works offline and needs no project.

```sh
genara model schema              # the parts: spec, services, endpoints, data-types, fields, tables, databases …
genara model schema spec         # the whole specification file, as genara plugin dev --spec takes it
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

A project lives in one of the two: `genara link` refuses the folder of a local project, and `genara pull` renders only a
platform project's folder. `--backend local|cloud` with `--project` sends one command to another project; outside a
project folder a command needs both. A project.json without `backend` predates it and is read as `cloud`.

## Environment

| Variable | Meaning |
| --- | --- |
| `GENARA_PAT` | Personal access token for the platform. Wins over the stored login. |
| `GENARA_API_BASE` | Address of the platform. Default `https://app.genara.io`. |
| `GENARA_TIMEOUT` | Seconds a call to the platform may take before the command ends with exit code 5. Default 240. A call that takes longer than a second shows a waiting line in the terminal. |
| `GENARA_HOME` | Folder for the login, plugin cache and trust list. Default `~/.genara`. |
| `GENARA_DATA_DIR` | Folder of the database. A new version of genara may change the database at its first start; `backups/` in this folder keeps the three newest copies from before. |
| `GENARA_PROJECTS_DIR` | Folder for projects made in the web app. `init` uses the current directory. |
| `GENARA_REGISTRY_URL`, `GENARA_REGISTRY_TOKEN` | Plugin registry and its token; without the token the login credentials apply. |
| `GENARA_OIDC_TOKEN` | CI identity token for trusted publishing; traded for a 15-minute publish token. Ignored when `GENARA_REGISTRY_TOKEN` is set. |
| `GENARA_EMAIL`, `GENARA_PASSWORD` | Used by `login --password`. |
| `NO_COLOR` | Plain text. |

For a local platform stack, `GENARA_AUTH_URL`, `GENARA_PROJECT_URL`, `GENARA_CODEGEN_URL`,
`GENARA_PLUGIN_URL` and `GENARA_PERMISSION_URL` point each backend at its own address.
