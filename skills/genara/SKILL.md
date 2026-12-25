---
name: genara
description: Build a backend with Genara. Model services, data types, databases, tables, endpoints and their connections with the genara command line, render the code, then write the logic in the generated files. Use when a task says to use Genara, or when the folder holds .genara/project.json.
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
       callers: [World]            # who may call its endpoints: World = anyone, Signed in = any signed-in caller, or an actor;
                                   # without it they are closed. A resource or an endpoint may have callers of its own
       flow: <flow>                # a name for the drawing that shows who calls what; a resource has one of its own name
   databases:                      # leave out databases and tables when nothing is stored
     - name: <database>            # lower-case letters, digits and dashes
       kind: relational
       services: [<service>]       # connects its endpoints with the database, which gives the service its database client
   resources:                      # what is stored and served: each entry is the table, the data types and the endpoints of one thing
     - name: author                # singular; gives the table authors, the paths /authors and /authors/:id and the data types
                                   # AuthorInput, AuthorUpdate and Author; the id is there by itself
       fields:
         - name:STRING min=1
         - email:STRING unique format=email
     - name: article
       list: page                  # {items, total}, with limit and offset in the query; without it the list is an array
       without: [update]           # of create, list, get, update, delete; an update is a PATCH
       fields:                     # name:TYPE, ? = may be left out, nullable = may be null, then rules and what the field is:
         - title:STRING min=1 max=100
         - authorId:STRING ref=authors filter                     # an author with articles cannot be deleted, that answers 409;
                                                                  # on-delete=cascade deletes the articles too. filter = in the query
         - wordCount:INTEGER min=0
         - language:STRING default=en                             # a default makes the field optional in the body
         - code:STRING? unique pattern=^\d{4}$                     # a pattern comes last
         - state:ArticleState default=draft readonly              # readonly = the service sets it, not in the body; fixed = no update
         - createdAt:DATE readonly default=now()                  # DATE is a date with a time
         - comments:INTEGER computed                              # in the answer only, no column
       unique: [authorId, title]   # together: the database refuses the second row, which answers 409; it covers every
                                   # row of the table, a condition is not possible
   enums:                          # fixed values; the name is a field type, the column stays text
     - {name: ArticleState, values: [draft, published]}
   endpoints:                      # all others; response: status and data type
     - {name: publish article, method: POST, path: '/articles/:id/publish', response: 200 Article}
     - {name: tag article, method: POST, path: '/articles/:id/tags', body: TagInput, response: '201 Tag[]'}
   data-types:                     # those of the other endpoints; [] = list
     - name: TagInput
       fields:
         - names:STRING[] min=1
     - name: Tag
       fields:
         - name:STRING
         - note:STRING nullable
   tables:                         # those no resource has; column: name:type, ? = nullable, then pk, unique, ref=, on-delete=, default=
     - name: article_tags
       columns:
         - id:uuid pk
         - article_id:uuid ref=articles on-delete=cascade
         - name:text
         - created_at:timestamptz default=now()
       indexes:
         - {unique: true, columns: [article_id, name]}
   ```

   A data type, table or endpoint you list yourself replaces the one of its name that a resource would give.

   Only when the project has them: `actors: [{name: admin}]` are roles, for `callers`. `functions: [{name: <function>, input:
   Article, callers: ['POST /articles']}]` are units of work an endpoint hands over to. `connections: [{from: 'POST /articles',
   to: <name>, flow: articles}]` is any other call, such as to an event or an external tool.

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
  endpoint has its typed method there, already called by its handler. Those that create, list, get, update and delete the
  rows of a table are written and know what the model says; add your own rules to them. Replace each
  `throw new Error('… is not implemented')`; the README lists them.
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
