# @genara-io/engine

The generation kernel for Genara plugins: applies a plugin stack to a workspace, computes change sets
and transitions, loads plugin bundles and speaks the runner protocol. Hosts use it: the code generator,
the plugin runner and Genara OSS. A plugin itself needs only `@genara-io/plugin-sdk`.

Cut out of `@genara-io/plugin-sdk` on 2026-12-16. Subpaths: `.` (kernel), `./runtime` (loaders, protocol),
`./sync` (node only: the sync of a project folder as `genara run` does it, for any host).

```ts
import { platformSync, syncFolder } from '@genara-io/engine/sync';

const result = await syncFolder({ root, requestSync: platformSync({ apiBase: 'https://app.genara.io', token, projectId }) });
// written, deleted, merged (hand edits kept), conflicts (a .rej beside each file whose edit did not apply)
```

Which interface uses which part: [docs/PACKAGES.md](../../docs/PACKAGES.md).

```sh
bun install          # builds the linked libraries first (postinstall)
bun run build
bun run test:ci
```
