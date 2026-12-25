---
name: genara
description: Build a backend with Genara. Model services, data types, databases, tables and endpoints with the genara command line, render the code, then write the logic in the generated files. Use when a task says to use Genara, or when the folder holds .genara/project.json.
compatibility: Needs genara, node and bun on the PATH. When `genara --version` answers, genara is installed; do not install it again, that can replace it with another version. Only when it is missing, `npm install -g @genara-io/cli`; never `npx genara`.
---

# Build with Genara

Genara turns a model of the system into code. You write the model in one file, `model.yaml`. `genara model apply` stores
it and `genara pull` writes the code into the project folder. You write only the business logic by hand.
`genara guide` prints this text.

## Build a project

Run every `genara` command in the project folder.

1. `genara init <project> --yes`, once.
2. `genara install genara/nestjs genara/sqlite genara/prisma` for a NestJS service on SQLite: it needs all three, sqlite
   renders the tables and migrations, prisma the database client. Without a database `genara install genara/nestjs` is
   enough. `genara plugin list` shows the other plugins.
3. Write `model.yaml`. This example shows every form; the names in it are placeholders.

   ```yaml
   services:                       # a service is one program with a port of its own; it holds any number of resources
     - name: <service>
       baseUrl: /
   databases:                      # leave out databases and tables when nothing is stored
     - name: <database>            # lower-case letters, digits and dashes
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
       indexes:                    # unique over several columns: the database refuses the second row, which answers 409;
                                   # it covers every row of the table, a condition is not possible
         - {unique: true, columns: [author_id, created_at]}
   enums:                          # fixed values; the name is a field type, the column stays text
     - {name: ArticleState, values: [draft, published]}
   data-types:                     # field: name:TYPE, [] = list, ? = may be absent, nullable = may be null, then rules
     - name: ArticleInput          # a request body
       fields:
         - title:STRING min=1 max=100
         - authorEmail:STRING format=email
         - wordCount:INTEGER min=1
         - tags:STRING[]?
         - code:STRING pattern=^\d{4}$
     - name: ArticleFilter         # the query of a list
       fields:
         - limit:INTEGER? min=1 max=100
     - name: Article               # an answer
       fields:
         - id:STRING
         - title:STRING
         - state:ArticleState
         - deletedAt:STRING nullable
   endpoints:                      # response: status and data type
     - {name: create article, method: POST, path: /articles, body: ArticleInput, response: 201 Article}
     - {name: list articles, method: GET, path: /articles, query: ArticleFilter, response: '200 Article[]'}
     - {name: get article, method: GET, path: '/articles/:id', response: 200 Article}
     - {name: publish article, method: POST, path: '/articles/:id/publish', response: 200 Article}
     - {name: delete article, method: DELETE, path: '/articles/:id', response: 204}
   ```

   Column types: text, uuid, integer, bigint, boolean, decimal, float8, timestamptz, date, jsonb. Column names are
   snake_case. On SQLite an `integer` column holds whole numbers up to 9007199254740991 and the client returns a `number`;
   `bigint` returns a BigInt, which JSON cannot write. On PostgreSQL `integer` ends at 2147483647. An INTEGER field refuses larger numbers than
   9007199254740991 by itself. Field types: STRING, INTEGER, DOUBLE, BOOLEAN, DATE or the name of a data type
   or an enum. The example and these lists are the whole format of these parts. `genara model schema` describes how Genara
   stores the model, in another spelling; this file does not need it.
4. `genara model apply -f model.yaml`. It names every entry it refuses; correct the file and apply it again.
5. `genara pull`. When it prints a `warning:`, correct `model.yaml`, apply and pull again before you write code.

## Write the logic

The pull generates routes, status codes, request validation (400, also for unknown fields), tables, migrations, the
database client, 409 for a query that breaks a `unique` column or a reference, and `main.ts`, which listens on `PORT` on
every address. All of it works as it is. Do not write or change it by hand, least of all in `databases/`.

- `services/<service>/README.md` names the database client and its models, the files the logic goes into, each method there
  with its input and answer, and the commands to build, run and test the service. Read it first: the logic needs no other
  generated file. The data types have the fields of the model.
- The logic goes into `services/<service>/src/<resource>/<resource>.service.ts`, one for each first part of the paths. Every
  endpoint has its typed method there, already called by its handler: replace each `throw new Error('… is not implemented')`.
- A project from before that layout has one `src/<service>.service.ts`. There, replace each `//Your code comes here` in
  `src/<service>.controller.ts` with a call of it: `return this.<service>.<method>(body);`.
- The database client returns the columns of the model (`created_at`), not the fields of a data type (`createdAt`).

## Change a project

- Change `model.yaml`, apply it, pull. Do not build a part by hand that the model can say. An entry is found by its name.
- Your hand edits stay. Where one and the render changed the same lines, yours stays and pull ends with exit code 4:
  `genara conflicts` shows each place, `genara resolve <file> --take <n>`, `--theirs` or `--mine` finishes it. When neither
  is right, edit the file, then `--mine`.
- Leave `.genara/` as it is.
- `genara model <part> list` shows what is there, `genara model <part> delete <name> --yes` removes an entry.
- Install the command line, when it is missing, with `npm install -g @genara-io/cli` and
  `genara extension install local-workspace model-editor render-sync`. Never run `npx genara`: the npm package `genara`
  is an unrelated program by someone else.
