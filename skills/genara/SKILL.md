---
name: genara
description: Build a backend with Genara. Model services, data types, databases, tables, endpoints and their connections with the genara command line, render the code, then write the logic in the generated files. Use when a task says to use Genara, or when the folder holds .genara/project.json.
compatibility: Needs genara, node and bun on the PATH. When `genara --version` answers, genara is installed; do not install it again, that can replace it with another version. Only when it is missing, `npm install -g @genara-io/cli` and `genara extension install local-workspace model-editor render-sync`, for a project of the platform without `local-workspace`; never `npx genara`, that is an unrelated program.
---

# Build with Genara

Genara turns a model of the system into code. You write the model in one file, `model.yaml`, and only the business logic by
hand. `genara guide` prints this text.

## Find out where the project lives

Run every `genara` command in the project folder. `genara status` says which of these it is:

- **No project yet.** Start with step 1 below. When the task names a project of the platform, link it instead:
  `genara link --list --json` shows them, `genara link <slug>` binds one to the folder.
- **A local project.** Skip step 1. `genara model show` prints the model that is there.
- **A project of the platform.** Skip step 1; `genara init` is only for local projects. The other steps are the same. Each
  change of the model holds at once for everyone in the project. So apply only what the task asks for, and look at
  `genara model apply --plan` first: it writes nothing. When a command asks for a login, let the user
  run `genara login`; do not run it yourself.

## Build a project

1. `genara init <project> --yes`, once.
2. `genara install genara/nestjs genara/sqlite genara/prisma` for a NestJS service on SQLite: sqlite renders the tables and
   migrations, prisma the database client. Without a database `genara install genara/nestjs` is enough. `genara plugin list`
   shows the other plugins.
3. `genara model`, once. It prints the whole language of the model with an example, and what this project still lacks. No
   other help is needed.
4. Write `model.yaml` in that language. Use a `resource` wherever it fits, and `type`, `endpoint` and `table` for the rest.
5. `genara model apply`. It names every line it refuses; correct the file and apply it again.
6. `genara pull` writes the code. It names each file with the number of its changed lines, then the methods to write. When it
   counts warnings, read them in the log it names and correct the model before you write code; a new task does not need
   that log. `genara pull --dry-run` ends with exit code 0 when code and model fit together, with 6 when not.

## Write the logic

The pull generates routes, status codes, request validation (400, also for unknown fields), tables, migrations, the
database client, 409 for a query that breaks a `unique` column or a reference, and `main.ts`, which listens on `PORT` and
on `HOST`, every address without it. All of it works as it is. Do not write or change it by hand, least of all in `databases/`.

- The logic goes into `services/<service>/src/<resource>/<resource>.service.ts`, one for each first part of the paths. Every
  endpoint has its typed method there. Those that create, list, get, update and delete the rows of a table are written; add
  your own rules to them. The other methods are empty: write their bodies.
- For it you need to read that class, `services/<service>/prisma/<database>/schema.prisma` and `package.json` for the
  commands. No other generated file, no README.
- The database client returns the columns of the model (`created_at`), not the fields of a data type (`createdAt`).

## Change a project

- `model.yaml` and the service classes say what the project does.
- Change `model.yaml`, apply it, pull. Do not build a part by hand that the model can say. What the file no longer names
  stays; `genara model delete <kind> <name>` removes a thing, `genara model disconnect <a> <b>` an access.
- Before you change a type or endpoint others may use: `genara model impact <name>` lists what names it and who calls that.
- Your hand edits stay. Where one and the render changed the same lines, yours stays and pull ends with exit code 4:
  `genara conflicts` shows each place, `genara resolve <file> --take <n>`, `--theirs` or `--mine` finishes it. When neither
  is right, edit the file, then `--mine`.
- Leave `.genara/` as it is.
