---
name: genara
description: Build a backend with Genara. Model services, data types, databases, tables, endpoints, functions and their connections with the genara command line, render the code, then write the logic in the generated files. Use when a task says to use Genara, or when the folder holds .genara/project.json.
compatibility: Needs the genara command line (npm @genara-io/cli, installed globally; never `npx genara`), node and bun on the PATH.
---

# Build with Genara

Genara turns a model of the system into code. You change the model with `genara model`.
`genara pull` writes the code into the project folder. You write the business logic by hand in the generated files.
`genara guide` prints this text.

## Find your way

- Run the command line as `genara`. When it is missing, install it with `npm install -g @genara-io/cli`, then
  `genara extension install local-workspace model-editor render-sync`. Never run `npx genara`: the npm package
  `genara` is an unrelated program by someone else.
- `genara status` says which project this folder belongs to and where its model lives. A local project needs no login.
- `genara model --help` lists the parts of the model. `genara model <part> <verb> --help` shows each option with an example.
- `genara model schema <part>` prints the fields and allowed values of a part, such as `tables` or `endpoints`.
- Add `--json` to get JSON. An error names the field that failed and ends with a fixed exit code.
- Where an option takes an id, the name of an existing element works too.

## Build a project

1. Run `genara init <name> --yes` once in the project folder. It writes `.genara/project.json`.
2. Install the plugins of your stack. `genara plugin list` shows the catalog.
   `genara install genara/nestjs` installs `genara/nestjs`; `genara ls` lists what the project has.
   A NestJS service on SQLite takes `nestjs`, `sqlite`, `prisma` and `class-validator`.
3. Model the parts in this order. A later part names the earlier ones.
   1. A service: `genara model services create --name <service> --base-url /`. Choose the name yourself.
   2. A database: `genara model databases create --name shop --kind relational`. The plugin chooses the engine.
   3. Tables: `genara model tables create --database shop --name books --columns '{"id":"c1","name":"id","type":"uuid","primaryKey":true}' '{"id":"c2","name":"title","type":"text"}'`.
      Give `--foreign-keys` only when the table has some: `{"columnIds":["c2"],"targetTableId":"<table id>","targetColumnIds":["c1"]}`.
   4. Data types for request bodies, path parameters and answers:
      `genara model data-types create --name BookInput --declaration-style class-validator --fields 'title:STRING' 'tags:STRING[]?'`.
      `[]` makes a list, `?` makes a field optional.
   5. Endpoints, every one the task needs: `genara model endpoints create --service <service> --name 'create book' --method POST --path /books --body-datatype-id BookInput --response-data-types '{"httpStatusCode":201,"dataTypeId":"Book"}'`.
      A path parameter needs its own data type: `--path-param-datatype-id BookId`.
      Do not skip this step. A service without endpoints renders as an empty app with no routes and no database client.
   6. Functions, when an endpoint hands work to a unit of its own: `genara model functions create --service <service> --name 'charge card' --input-data-type-id ChargeInput --output-data-type-id Receipt`.
      Give the input and output types: a function called from another workload is a remote call and needs them.
   7. Connections say who may call or access what. They hold all access. Connect each endpoint or function to what it uses:
      `genara model connections 'POST /books' shop --access readwrite --flow 'create book'`.
      An end is an endpoint (`POST /books`, or `orders:POST /books` when two services share the path), a function, an
      event, a cron job, a database, an external tool or an actor, by name or id. A service is never an end:
      `genara model connections <caller> <service> --all` connects the caller to each endpoint and function of the service.
      An endpoint nobody is connected to is closed. `World` makes one public: `genara model connections World 'GET /books' --flow 'browse books'`.
      `Signed in` lets any signed-in caller in; `genara model actors create --name admin` adds a role.
      Name a flow with `--flow`: a flow is the readable view of one data flow, made on first use. A connection that no
      flow draws is a warning. Without a database connection the service gets no database client and no models.
   8. Workloads, only when several services run as one process: `genara model workloads create --name shop --services orders billing`.
      A service in no workload runs on its own.
4. Run `genara pull` in the project folder. It lists every file it wrote. `genara watch` pulls again on every model change.
   The service lands in `services/<service>/`, the database in `databases/<database>/`. The render writes no business logic.
   When the pull prints a `warning:`, the model lacks a part. Run the command the warning names, pull again, and only then
   write code. An empty controller or a schema with only a datasource means a missing endpoint or connection, not a broken render.
5. Write the logic in the generated files.

## Change a project

- Change the model first, then pull again. Do not build a part by hand that the model can say.
- Your hand edits stay. A clash lands in a `*.rej` file. Merge it by hand and delete it: while one is left, every pull ends with exit code 4.
- Leave `.genara/` as it is. `.genara/spec.json` is the record of the last pull, not the model.
