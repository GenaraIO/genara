# @genara-io/plugin-testing

The test harness for Genara plugins: run a stack in memory, assert determinism, diff two runs, seed a
spec with databases and buckets, and `MINI_SPEC`, a small but schema-valid specification. A plugin
takes it as a devDependency; the preview services use `./mini-spec` as their sample project.

Cut out of `@genara-io/plugin-sdk` on 2026-12-16. Subpaths: `.` (harness), `./mini-spec`.

## Plugins from the registry

A test can run published plugins next to its own. Pin each one to a fixed version, so a new release
never changes a test result:

```ts
import { loadRegistryStack, resolveRegistryPins, runStack } from '@genara-io/plugin-testing';

const pins = await resolveRegistryPins({ 'genara/postgresql': '2.17.0', 'genara/prisma': '4.20.0' });
const plugins = await loadRegistryStack(pins, 'genara/prisma');
```

A plugin that lives in the same repository can be pinned to its source folder instead. It needs no
release and no registry; the test runner must read TypeScript, as bun does:

```ts
const pins = await resolveRegistryPins({ 'genara/prisma': 'file:../prisma' }, undefined, import.meta.dir);
```

The registry is `GENARA_REGISTRY_URL` (default `https://registry.genara.io`). A request carries
`GENARA_REGISTRY_TOKEN`, else the login `genara login` stored under `GENARA_HOME`, else none and reads
the public routes. Each artifact is cached under `GENARA_HOME/plugins/`, shared with the CLI.
Bundles built under an older SDK name (`@genara-io/sdk`) load against the current packages.
