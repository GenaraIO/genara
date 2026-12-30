---
name: genara
description: Build a backend with Genara. Model services, data types, databases, tables, endpoints and their connections with the genara command line, render the code, then write the logic in the generated files. Use when a task says to use Genara, or when the folder holds .genara/project.json.
compatibility: Needs genara, node and bun on the PATH. When `genara --version` answers, genara is installed; do not install it again, that can replace it with another version. Only when it is missing, `npm install -g @genara-io/cli`; never `npx genara`.
---

# Build with Genara

Genara turns a model of the system into code. You write the model in one file, `model.yaml`. `genara model apply` stores
it and `genara pull` writes the code into the project folder. You write only the business logic by hand.
`genara guide` prints this text.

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
2. `genara install genara/nestjs genara/sqlite genara/prisma` for a NestJS service on SQLite: it needs all three, sqlite
   renders the tables and migrations, prisma the database client. Without a database `genara install genara/nestjs` is
   enough. `genara plugin list` shows the other plugins, `genara plugin show <plugin>` the options of one.
3. `genara model`, once. It prints the whole language of the model with an example for every kind of line, and what this
   project still lacks. No other help is needed to write the model.
4. Write `model.yaml` in that language. A few lines as an example; the names in it are placeholders:

   ```yaml
   add:
     - service <service> /
     - database <database>
     - enum ArticleState draft published
     - resource author name:STRING min=1  email:STRING unique format=email
     - resource article authorId:STRING ref=authors filter  title:STRING min=1 max=100  code:STRING? unique pattern=^\d{4}$  state:ArticleState default=draft readonly  createdAt:DATE readonly default=now()
     - type TagInput names:STRING[] min=1
     - endpoint POST /articles/:id/publish 200 Article
     - endpoint POST /articles/:id/tags body=TagInput 200 Article
     - table article_tags unique=article_id,name id:uuid pk  article_id:uuid ref=articles on-delete=cascade  name:text
   connect:
     - World <service>
     - <service> <database>
   ```

   - A service is one program with a port of its own; it holds any number of resources.
   - A `resource` is a thing that is stored and served. It makes the table `articles`, the paths `/articles` and
     `/articles/:id`, and the types `ArticleInput`, `ArticleUpdate` and `Article`; the id is there by itself. Use it wherever
     it fits, and `type`, `endpoint` and `table` for the rest. One you add yourself replaces the one of its name that a
     resource would make.
   - `ref=`: a row others refer to cannot be deleted, that answers 409. An optional reference (`ref=` with `?`) is emptied
     instead; `on-delete=restrict` keeps the 409 there too. `on-delete=cascade` deletes the rows that refer. `unique=a,b`
     covers every row of the table; a condition is not possible.
   - `table loans index=book_id`, without a column, adds an index to a table that is there, also to the one of a resource.
   - A default makes a field optional in the body. A field that the caller must not send is `readonly`. `list=page` answers
     `{items, total}` with `limit` and `offset` in the query; without it a list is an array.
   - What nothing is connected to stays closed. A connection holds for what the service has when it is applied; applying the
     file again covers what came later.
   - On SQLite an `integer` column holds whole numbers up to 9007199254740991 and the client returns a `number`; `bigint`
     returns a BigInt, which JSON cannot write. On PostgreSQL `integer` ends at 2147483647.
5. `genara model apply`. It names every line it refuses; correct the file and apply it again. For a single change the line works
   as a command too: `genara model add enum Color red green`, `genara model connect World <service>`.
6. `genara pull`. It names each file with the number of its changed lines, then the methods to write. That is enough to go on.
   When it counts warnings, read them in the log it names and correct the model before you write code. The log and the diff
   are about the last pull only: at the start of a new task the code says more.

## Write the logic

The pull generates routes, status codes, request validation (400, also for unknown fields), tables, migrations, the
database client, 409 for a query that breaks a `unique` column or a reference, and `main.ts`, which listens on `PORT` and
on `HOST`, every address without it. All of it works as it is. Do not write or change it by hand, least of all in `databases/`.

- Read the code, not the README: the service class you work on, `services/<service>/prisma/<database>/schema.prisma` for the
  models and relations of the client, `package.json` for the commands. The data types have the fields of the model. The
  logic needs no other generated file.
- The logic goes into `services/<service>/src/<resource>/<resource>.service.ts`, one for each first part of the paths. Every
  endpoint has its typed method there, already called by its handler. Those that create, list, get, update and delete the
  rows of a table are written and know what the model says; add your own rules to them. The other methods are empty: write
  their bodies. The build names each that still owes an answer.
- A project from before that layout has one `src/<service>.service.ts`. There, replace each `//Your code comes here` in
  `src/<service>.controller.ts` with a call of it: `return this.<service>.<method>(body);`.
- The database client returns the columns of the model (`created_at`), not the fields of a data type (`createdAt`).

## Change a project

- Change `model.yaml`, apply it, pull. Do not build a part by hand that the model can say. A thing is found by its name; a
  file in the longer form (`services:`, `resources:` …) still works.
- Your hand edits stay. Where one and the render changed the same lines, yours stays and pull ends with exit code 4:
  `genara conflicts` shows each place, `genara resolve <file> --take <n>`, `--theirs` or `--mine` finishes it. When neither
  is right, edit the file, then `--mine`.
- Leave `.genara/` as it is.
- `genara model show` prints what is there as the same lines. What the file does not name stays; `genara model delete <kind>
  <name>` removes a thing, `genara model disconnect <a> <b>` an access.
- Before you change a type or endpoint others may use: `genara model impact <name>` lists what names it and who calls that.
  `genara model apply` names those callers too: look at the code of each, the model cannot tell whether it still fits.
- Install the command line, when it is missing, with `npm install -g @genara-io/cli` and
  `genara extension install local-workspace model-editor render-sync`; a project of the platform does without
  `local-workspace`. Never run `npx genara`: the npm package `genara`
  is an unrelated program by someone else.
