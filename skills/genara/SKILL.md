---
name: genara
description: Build a backend with Genara. Model services, data types, databases, tables and endpoints with the genara command line, render the code, then write the logic in the generated files. Use when a task says to use Genara, or when the folder holds .genara/project.json.
compatibility: Needs the genara command line (npm @genara-io/cli), node and bun on the PATH.
---

# Build with Genara

Genara turns a model of the system into code. You change the model with `genara model`.
`genara render` writes the code into the project folder. You write the business logic by hand in the generated files.
`genara guide` prints this text.

## Find your way

- `genara status` says which project this folder belongs to and where its model lives.
- `genara model --help` lists the parts of the model. `genara model <part> <verb> --help` shows each option with an example.
- `genara model schema <part>` prints the fields and allowed values of a part, such as `tables` or `endpoints`.
- Add `--json` to get JSON. An error names the field that failed and ends with a fixed exit code.
- Where an option takes an id, the name of an existing element works too.

## Build a project

1. Run `genara init <name> --yes` once in the project folder. It writes `.genara/project.json`.
2. Switch on the plugins of your stack. `genara plugin list` shows the catalog.
   `genara model plugins update genara nestjs --enabled` switches on `genara/nestjs`.
   A NestJS service on SQLite takes `nestjs`, `sqlite`, `prisma` and `class-validator`.
3. Model the parts in this order. A later part names the earlier ones.
   1. A service: `genara model services create --name app --base-url /`.
   2. A database: `genara model databases create --name shop --kind relational`. The plugin chooses the engine.
   3. Connect the service to the database with a workflow arrow from app to the database, in genara studio or with:
      `genara model workflows create --name "app uses shop" && genara model workflows save-canvas "app uses shop" --elements '{"s":{"type":"service","serviceId":"app","position":{"x":0,"y":0}},"d":{"type":"database","databaseId":"shop","position":{"x":300,"y":0}}}' --connectors '{"a":{"originId":"s","destinationId":"d","access":"readwrite"}}'`.
      On the platform also: `genara model databases link shop --service app --access readwrite`.
      Without it the service gets no database client and no models. The render warns about it and prints these commands.
   4. Tables: `genara model tables create --database shop --name books --columns '{"id":"c1","name":"id","type":"uuid","primaryKey":true}' '{"id":"c2","name":"title","type":"text"}'`.
      Give `--foreign-keys` only when the table has some: `{"columnIds":["c2"],"targetTableId":"<table id>","targetColumnIds":["c1"]}`.
   5. Data types for request bodies, path parameters and answers:
      `genara model data-types create --name BookInput --declaration-style class-validator --fields 'title:STRING' 'tags:STRING[]?'`.
      `[]` makes a list, `?` makes a field optional.
   6. Endpoints: `genara model endpoints create --service app --name 'create book' --method POST --path /books --body-datatype-id BookInput --response-data-types '{"httpStatusCode":201,"dataTypeId":"Book"}'`.
      A path parameter needs its own data type: `--path-param-datatype-id BookId`.
4. Run `genara render` in the project folder. It lists every file it wrote.
   The service lands in `services/<service>/`, the database in `databases/<database>/`. The render writes no business logic.
5. Write the logic in the generated files.

## Change a project

- Change the model first, then render again. Do not build a part by hand that the model can say.
- Your hand edits stay. A clash lands in a `*.rej` file. Merge it by hand and delete it: while one is left, every render ends with exit code 4.
- `genara render --plan` shows what a render would change and writes nothing.
- Leave `.genara/` as it is. `.genara/spec.json` is the record of the last render, not the model.
