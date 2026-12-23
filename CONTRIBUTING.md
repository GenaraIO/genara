# Contributing to Genara OSS

Thank you for your interest. Bug reports, ideas, plugins and code are welcome. To ask a question
or talk an idea through first, join us on [Discord](https://discord.gg/aaEfuSaCP3).

## Before you start

- Open an issue first for anything bigger than a small fix. We agree on the plan before you build.
- One change per pull request. Keep it small enough to review in one sitting.

## Set up

You need [Bun](https://bun.sh) and Node 24.

```sh
bun install
bun run test     # builds the SDK packages and the Prisma client first
bun run serve    # the same, then the web app at http://127.0.0.1:3000
```

## Rules for a change

- Write a test for every change. `bun run test` must pass.
- Comments are the exception. Write one line, in English, and only when the code cannot say it.
- Every regular expression gets a one-line comment above it: what it accepts and what it rejects.
- Name a function with a verb: `parseSlug`, `buildPlan`, `findProject`.
- Do not edit generated files by hand when the model can say it. Change the model and render again.
- Change the database only with a migration under `databases/genara-db/prisma/migrations/`.

## Writing a plugin

A plugin is a folder with a `plugin.json` and a program. Run `genara plugin dev` in its folder to render a
specification with it on every change. Ship it with `genara plugin publish`.

## License

Genara is published under the [Sustainable Use License](LICENSE.md). By contributing you agree that your
contribution is licensed under the same terms and that Genara may also offer it under a commercial license.
