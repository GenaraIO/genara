# Which interface uses which code

Genara has several interfaces: the command line (`genara` and its extensions), the local Studio (the web app
`genara studio` starts), the platform services (code generator, plugin runner, git-publisher) and plugins. They share
logic only through packages on npm or through code in this repository. This page says where each feature lives and who
uses it, so a feature is written once.

## The rule

- Code that an interface **outside this repository** needs goes into a published package: `@genara-io/engine`,
  `@genara-io/sync`, `@genara-io/model`, `@genara-io/plugin-sdk` and the rest under `packages/` that are not private.
- Inside this repository a library names another as `"workspace:^"`: bun links the folder, whatever its version. Packing
  (`bun pm pack`, which `scripts/stage-npm.sh` runs before `npm stage publish`) writes `^<version>` in its place, so
  other projects resolve it from npm as usual. `file:` would stay `file:` in the published package.
- `packages/core` and `packages/cli-kit` are private (`"private": true`). Only the command line and the local Studio
  in this repository use them, through relative imports. A platform service never imports them, and never copies
  them either: what it needs moves into a published package first.
- The command line bundles every library of this repository, so a release of it never waits for one on npm. Only the
  packages plugins load at run time stay dependencies of `plugin-authoring` and `local-workspace`.

## Features

| Feature | Lives in | Command line | Studio | Platform | Plugins |
|---|---|---|---|---|---|
| Render a spec with a plugin stack | `@genara-io/engine` (`renderProject`, `applyStack`) | `genara pull` (local), `genara plugin dev` | export, render to folder | code generator, plugin runner | `plugin-testing` |
| Change sets: diff two renders, apply edits with merge | `@genara-io/engine` (`diffRenders`, `applyChangeSet`, `syncChangeSet`) | via the sync | via the sync | code generator (`/sync`) | – |
| Sync a project folder: edits on disk, formatter, `.rej` on conflicts, spec snapshot | `@genara-io/sync` (`syncFolder`, `platformSync`, `DiskStore`) | `genara pull`, `genara watch` | render to folder | git-publisher | – |
| Load plugin bundles and folders, runner protocol | `@genara-io/engine/runtime` | `genara pull` (local), `genara plugin dev` | render | code generator, plugin runner | – |
| The model types and the spec | `@genara-io/model` | everywhere | everywhere | everywhere | everywhere |
| Plugin API: manifest, workspace, helpers | `@genara-io/plugin-sdk` | plugin commands | – | plugin runner, plugin service | every plugin |
| The local database and its modeling API | `packages/core` (`db`, `modeling/`, `server/api/`) | `genara model` (local backend), `genara init` | everything | – (the platform has project-service) | – |
| Spec import and export (local projects) | `packages/core` (`spec/`) | `genara init --from-spec` | import, export | – | – |
| Request and response schemas of the local API | `packages/core` (`schemas/`) | – | the web app (`@core/schemas`) | – | – |
| Folder pointer and credentials (`.genara/project.json`, `credentials.json`) | `packages/core` (`config`) | every command | – | – | – |
| Trust of format commands and plugins on this computer | `packages/core` (`plugins/trust`, `sync/formatter`) | `genara pull`, `genara plugin dev` | render | – (a platform host decides itself) | – |
| Plugin registry: catalog, publish | `packages/core` (`plugins/registry`, `plugins/bundle`) | `genara plugin list`, `genara plugin show`, `genara plugin publish` | – | – | `scripts/build-catalog.ts` |
| REST client of the platform, output, prompts, help | `packages/cli-kit` | every command | – | – | – |

## The sync for a host outside this repository

`@genara-io/sync` is what `genara run` does, as a function that prints nothing:

```ts
import { platformSync, syncFolder } from '@genara-io/sync';

const result = await syncFolder({
  root: repo,
  requestSync: platformSync({ apiBase: 'https://app.genara.io', token: process.env.GENARA_PAT!, projectId }),
});
// result.written, result.deleted, result.merged (hand edits kept), result.conflicts (a .rej beside each; listConflicts and resolvePlaces finish them)
```

Without `format`, no format command of `.genara/project.json` runs; prettier or biome still format the files if the
project has them installed. The command line passes `format: readFormatSetup(root)`, which asks this computer's
trust list. Files under `genara/tasks/` are never deleted by a sync: they belong to the user once written.
