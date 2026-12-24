---
name: genara
description: Build a backend with Genara. Model services, data types, databases, tables and endpoints with the genara command line, render the code, then write the logic in the generated files. Use when a task says to use Genara, or when the folder holds .genara/project.json.
compatibility: Needs the genara command line (npm @genara-io/cli, installed globally; never `npx genara`), node and bun on the PATH.
---

# Build with Genara

Genara turns a model of the system into code. You write the model in one file, `model.yaml`. `genara model apply` stores
it and `genara pull` writes the code into the project folder. You write only the business logic by hand.
`genara guide` prints this text.

## Build a project

Run every `genara` command in the project folder.

1. `genara init <project> --yes`, once.
2. `genara install genara/nestjs genara/sqlite genara/prisma` for a NestJS service on SQLite. Without a database
   `genara install genara/nestjs` is enough. `genara plugin list` shows the other plugins.
3. Write `model.yaml`. This example shows every form you need; take the names from your task.

   ```yaml
   services:
     - name: <service>
       baseUrl: /
   databases:                      # leave out databases and tables when nothing is stored
     - name: <database>
       kind: relational
       services: [<service>]       # gives the service its database client
   tables:                         # column: name:type, ? = nullable, then pk, unique, ref=<table>, default=<value>;
                                   # on-delete=cascade deletes the row with the one it refers to, else that delete fails
     - name: authors
       columns:
         - id:uuid pk
         - email:text unique
     - name: articles
       columns:
         - id:uuid pk
         - author_id:uuid ref=authors on-delete=cascade
         - word_count:integer
         - created_at:timestamptz
         - state:text default=draft
         - deleted_at:timestamptz?
   enums:                          # fixed values; the name is a field type, the column stays text
     - {name: ArticleState, values: [draft, published]}
   data-types:                     # field: name:TYPE, [] = list, ? = optional, then rules
     - name: ArticleInput          # the request body, with every rule of the task
       fields:
         - title:STRING min=1 max=100
         - authorEmail:STRING format=email
         - wordCount:INTEGER min=1
         - tags:STRING[]?
         - code:STRING pattern=^\d{4}$
     - name: Article               # the answer
       fields:
         - id:STRING
         - title:STRING
         - state:ArticleState
         - deletedAt:STRING nullable
   endpoints:                      # every endpoint of the task; response: status and data type
     - {name: create article, method: POST, path: /articles, body: ArticleInput, response: 201 Article}
     - {name: list articles, method: GET, path: /articles, response: '200 Article[]'}
     - {name: get article, method: GET, path: '/articles/:id', response: 200 Article}
     - {name: publish article, method: POST, path: '/articles/:id/publish', response: 200 Article}
     - {name: delete article, method: DELETE, path: '/articles/:id', response: 204}
   ```

   Column types: text, uuid, integer, bigint, boolean, decimal, float8, timestamptz, date, jsonb. Column names are
   snake_case. Field types: STRING, INTEGER, DOUBLE, BOOLEAN, DATE or the name of a data type
   or an enum.
4. `genara model apply -f model.yaml`. It names every entry it refuses; correct the file and apply it again.
5. `genara pull`. When it prints a `warning:`, correct `model.yaml`, apply and pull again before you write code.

## Write the logic

The pull generates routes, status codes, request validation (400, also for unknown fields), tables, migrations, the
database client and `main.ts`, which listens on `PORT` on every address. All of it works as it is. Do not write or change
it by hand, least of all in `databases/`.

- `services/<service>/README.md` shows the calls of the database client, a test and the commands. Read it first; there is
  no need to read the generated client.
- `services/<service>/src/<service>.service.ts`: write one method per endpoint here.
- `services/<service>/src/<service>.controller.ts`: replace each `//Your code comes here` with a call of that method,
  such as `return this.<service>.createArticle(body);`.
- Throw `NotFoundException` for 404 and `ConflictException` for 409, both from `@nestjs/common`.
- The database client returns columns (`created_at`); build the answer with the field names of the task (`createdAt`).

## Run and test it

In `services/<service>/`: `bun install`, `bun run build`, then `bun run start:prod`. The start migrates the database
first. The port comes from `PORT`, the database file from `DATABASE_URL`; a relative path counts from this folder.

`bun run test` runs `src/**/*.test.ts` and migrates the database first. A test needs no server: it calls the methods of
the service class. The README of the service has an example to copy. `describe`, `it`, `expect` and `beforeAll` all come
from an import of `bun:test`; none is global.

When the task asks for `start.sh` and `test.sh` in the project root, write them next to `model.yaml`, not into
`services/<service>/`. These are enough; `exec` lets `kill` stop the server.

```sh
#!/bin/sh
# <project root>/start.sh
set -e
cd "$(dirname "$0")/services/<service>"
bun install
bun run build
exec bun run start:prod
```

```sh
#!/bin/sh
# <project root>/test.sh
set -e
cd "$(dirname "$0")/services/<service>"
export DATABASE_URL="${DATABASE_URL:-file:$(mktemp -d)/test.db}"
bun install
bun run test
```

Try the server once, with a new database file, and stop it:

```sh
PORT=3999 DATABASE_URL="file:$(mktemp -d)/try.db" ./start.sh > /tmp/try.log 2>&1 &
sleep 20
curl -s -w ' %{http_code}\n' localhost:3999/<path>
kill $!
```

When every answer is a 500, or the log says `EADDRINUSE`, the server of an earlier try still runs on that port: take
another port. Do not delete the database file of a running server.

Stop it with `kill`, not with `pkill -f`: that pattern also matches the shell which runs the command, and ends it. Run the
tests with `./test.sh`: it takes a new database file each time, so a second run does not meet the rows of the first.

## Change a project

- Change `model.yaml`, apply it, pull. Do not build a part by hand that the model can say. An entry is found by its name.
- Your hand edits stay. A clash lands in a `*.rej` file: merge it by hand and delete it. While one is left, every pull
  ends with exit code 4.
- Leave `.genara/` as it is.
- `genara model <part> list` shows what is there, `genara model <part> delete <name> --yes` removes an entry.
- Install the command line, when it is missing, with `npm install -g @genara-io/cli` and
  `genara extension install local-workspace model-editor render-sync`. Never run `npx genara`: the npm package `genara`
  is an unrelated program by someone else.
