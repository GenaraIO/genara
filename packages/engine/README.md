# @genara-io/engine

The generation kernel for Genara plugins: applies a plugin stack to a workspace, computes change sets
and transitions, loads plugin bundles and speaks the runner protocol. Hosts use it: the code generator,
the plugin runner and Genara OSS. A plugin itself needs only `@genara-io/plugin-sdk`.

Cut out of `@genara-io/plugin-sdk` on 2026-12-16. Subpaths: `.` (kernel), `./runtime` (loaders, protocol).

```sh
bun install          # builds the linked libraries first (postinstall)
bun run build
bun run test:ci
```
