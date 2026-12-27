# Writing a plugin

> How to build a plugin for plugin model v2.
> The concept behind it is in the internal notes `KONZEPT.md`, which ship with the monorepo only.
> What a plugin has to do to work with the others is in the [plugin guide](../../docs/PLUGIN-GUIDE.md), with checklists.

## Folder layout

```
plugins/<name>/
├── plugin.json          the manifest (schema: src/manifest.ts in this package)
├── src/apply.ts         the program: export default definePlugin({ apply })
├── src/manifest.ts      recommended: the source of plugin.json, `export default defineManifest({…})`
├── assets/              optional: files that apply() copies as they are
├── tests/apply.test.ts  unit tests plus the mandatory test (assertDeterministic)
├── tests/manifest.test.ts  keeps plugin.json equal to src/manifest.ts (assertManifestInSync)
└── package.json         bun; dependency @genara-io/plugin-sdk
```

## Two kinds of plugins

The catalog knows two shapes. The choice decides where the work goes:

| | **declarative** | **imperative** |
| --- | --- | --- |
| Examples | zod, valibot, class-validator, pydantic, sqlmodel, extended-types | nestjs, helm-chart, auth-guard, k3s |
| Says | *what a type looks like* | *which files exist* |
| Work goes into | `contributes.typeMappings`, `modelDeclaration`, `declarationStyles` | `apply()`: write files, merge, change the AST |
| `apply()` does | mostly one `mergeJson` for the runtime dependency | everything |
| `plugin.json` comes from | `src/manifest.ts` (`bun run manifest`; a test keeps both equal) | by hand so far; `src/manifest.ts` works the same way |
| Rendered by | the service plugin that writes the type, through `plugin-sdk/declaration` | you |

## Write the manifest in TypeScript

`plugin.json` is a build result. The generator, the registry and the frontend read JSON.
The author writes TypeScript. That gives autocomplete, type errors and errors for unknown keys on every level.

```ts
// src/manifest.ts
import { defineManifest } from "@genara-io/plugin-sdk";

export default defineManifest({
  manifestVersion: 2,
  id: "genara/example",
  // …
});
```

```jsonc
// package.json
"scripts": { "manifest": "genara-plugin-manifest" }
```

```ts
// tests/manifest.test.ts
import { assertManifestInSync } from "@genara-io/plugin-testing";
test("plugin.json is up to date", async () => {
  await assertManifestInSync(`${import.meta.dir}/..`);
});
```

- `bun run manifest` writes `plugin.json`. `genara-plugin-manifest --check` only checks and exits with 1 when the file is stale.
- `defineManifest` returns the object unchanged. `plugin.json` holds exactly what you wrote, no defaults filled in.
- `defineManifest` checks at load time what TypeScript cannot see: the namespace-path id, semver ranges and paths.
- The model is `genara/zod`. pydantic and sqlmodel still use their own `scripts/write-manifest.ts`. The rest has handwritten JSON.

### Write the declaration (`modelDeclaration`) with types

```ts
// src/types.ts
import { defineDeclaration } from "@genara-io/plugin-sdk/declaration";

export const SHAPE = defineDeclaration({
  header: "export const {typeName}Schema = z.object({",
  fieldLine: "  {name}: {type},",
  arrayTemplate: "z.array({type})",
});
```

- The compiler checks every placeholder. `{nmae}` in `fieldLine` turns red with `{nmae} is not a placeholder in fieldLine; allowed: {annotations}
  {name} {type} {optional} {value}`. An `arrayTemplate` without `{type}` turns red with `arrayTemplate needs {type}`.
- `{value}` is the field name as it appears on the wire (enum value, Go `json` tag).
- Go renders its language profile itself (`languages/go/`): fields in gofmt columns, rules in the struct tag (`{annotations}`, comma separated)
  or in `Validate()`. `strategy` decides which rules: `validator` or `ozzo`. Any other strategy gives a plain struct.
- Hovering a field shows which placeholders apply there.
- Indentation is part of the generated code. The repo setting `editor.renderWhitespace: boundary` makes it visible in strings.
- At runtime `lintDeclaration` checks the same. `genara plugin dev` shows the result.

**Tools that help while writing:**

- `schema/plugin-manifest.schema.json` is the JSON Schema of the manifest. It is generated from `src/manifest.ts` (`bun run json-schema`).
  In VS Code it is bound to `plugins/*/plugin.json` through `json.schemas`. That gives autocomplete, inline errors and hover docs per field.
- `genara plugin dev [dir...] [--spec <file>] [--out <dir>]` (genara CLI) renders the specification with the plugins of the
  folders into `--out`, again on every change, and lists the files that are new, changed or removed. It runs
  `bun run manifest` first, when the script exists. For declarative plugins it also serves a preview page:
  - It renders the `modelDeclaration` live against demo types.
  - It shows manifest errors, placeholder typos (`lintDeclaration`) and whitespace.
  - It reloads on every change.
  - `--with` adds further catalog plugins as co-contributors (for example extended-types). The preview then looks like a real stack.

A concept plugin (no program yet) has only `plugin.json` and `KONZEPT.md`.
The orchestrator refuses it with a clear error.

## The manifest

```jsonc
{
  "manifestVersion": 2,
  "id": "genara/eslint",
  "version": "1.0.0",
  "displayName": "ESLint",
  "description": "Flat-config linting for generated services.",
  "vendor": "Genara",
  "category": "code-quality",
  "icon": "eslint",
  "engines": { "genara": "^2.0.0", "spec": "^9.0.0" },
  "main": "src/apply.ts",
  "ownedPaths": [],
  "dependencies": { "genara/nestjs": ">=0.1.0 <0.3.0" },
  "extends": { "genara/prettier": "^1.0.0", "genara/gitlab-ci-yml": "^1.0.0" },
  "compatibleWith": {},
  "conflictsWith": [],
  "target": "service",
  "contributes": { "options": [/* … */], "rules": [/* … */] }
}
```

**`icon`** is the picture of your plugin in the catalog, in the store and on every chip.
It is a name from `PLUGIN_ICONS` (`src/plugin-icons.ts`) or a PNG file in your plugin folder:

- For a brand, take the name from simpleicons.org, such as `nestjs`, `postgresql` or `docker`.
- For a plain symbol, take the name from lucide.dev, such as `shield-check` or `database-zap`.
- An unknown name is a manifest error. Without the field, the frontend shows a puzzle piece.
- If a name is missing, it goes into `PLUGIN_ICONS` first and then into the icon file of the frontend.
- For your own picture, give the relative path of a PNG, such as `"icon": "assets/icon.png"`.
  `"iconDark"` names a second PNG for dark backgrounds; it is always a path.
  `genara plugin publish` checks both files and sends them with the plugin.

An icon file must be:

- a PNG: SVG is refused, because an SVG can carry script;
- square, 128 to 1024 pixels on a side;
- at most 100 KB.

The path uses letters, digits, `_`, `.`, `-` and `/` only, with no `..` and no leading `/`.
The registry encodes the picture again, so it serves other bytes than your file.
A published version keeps its icon: a new icon needs a new version.

The three relation fields everything hangs on:

- **`dependencies`** is hard. The target MUST be in the stack and runs BEFORE you.
  Use it for the base without which your output makes no sense.
- **`extends`** is soft. If the target is MISSING, that is no error. If it IS there, the range must match, and you run after it.
  Use it for "if X is installed, I adapt", such as eslint against prettier or prisma against gitlab-ci.
- **`compatibleWith`** is pure UI information for the stack builder. It has no effect on order and no check at runtime.

**`ownedPaths`** names statically every path you create, change or delete.
That holds **also for foreign files you merge into** (`services/*/package.json`).
`*` matches inside one segment, `**` across any number of segments.
Since 0.2.1 the kernel checks this. A path outside the list aborts the whole run, with plugin id and path.

**There are no extension points.** The orchestrator additionally records what you write.
Your relation fields say what you support.
The base knows nothing about you. YOU are responsible for working with it. You prove it with tests against its version.

## The program

```ts
import { definePlugin } from "@genara-io/plugin-sdk";

export default definePlugin({
  async apply(ctx) {
    const endpoints = ctx.spec.endpointProvider.findByService(ctx.serviceId!);

    // Write your own files:
    await ctx.workspace.write(`services/${name}/.prettierrc`, renderConfig(ctx.config));

    // Change files of earlier plugins with the idempotent AST helpers:
    // applyModuleImports/applyDecorators/applyBootstrap from @genara-io/plugin-sdk/ast
    // work on the AST, not on text, and can run again without stacking.
    const source = await ctx.workspace.read(`services/${name}/src/app.module.ts`);
    await ctx.workspace.write(path, applyModuleImports(source, [{ symbol: "PrismaService", from: "./prisma.service" }]));

    // Merge package.json structurally (key level, never text):
    await ctx.workspace.mergeJson(`services/${name}/package.json`, {
      devDependencies: { eslint: "^9.0.0" },
      scripts: { "lint:ci": "eslint ." },
    });

    // React to other plugins: manifests are data, visible to all:
    if (ctx.plugins.has("genara/prettier")) { /* … */ }
  },
});
```

Rules the orchestrator enforces or records:

- Every path goes through the traversal guard. `..` and absolute paths throw an error.
- Deleting works ONLY through `ctx.workspace.delete()` (whiteout). A raw `fs.rm` into the overlay deletes nothing in the result.
- Everything you write or change lands in the write report. That includes raw `fs.writeFile` calls under `ctx.workspace.root`.
  There is no unobserved write path.
- The output must not use the network, the clock or randomness.
  Technically this is not prevented everywhere (locally only the file system is locked).
  Every violation costs you the determinism badge (see the mandatory test).
  Without the badge the round trip treats your files only conservatively as a whole.

## The mandatory test

Without a green `assertDeterministic` nothing is published.
The harness is the devDependency `@genara-io/plugin-testing` (`runStack`, `assertDeterministic`, `stubSpec`, `diffSnapshots`, `assertManifestInSync`).
The fixture `MINI_SPEC` comes from `@genara-io/plugin-testing/mini-spec`.
Template: `plugins/health/tests/apply.test.ts`.

```ts
import { MemoryStore, parseManifestV2 } from "@genara-io/plugin-sdk";
import { assertDeterministic, runStack, stubSpec, type StackInput } from "@genara-io/plugin-testing";
import { MINI_SPEC } from "@genara-io/plugin-testing/mini-spec";
import baseManifest from "@genara/monorepo-base/plugin.json";
import baseModule from "@genara/monorepo-base/src/apply";
import nestManifest from "@genara/nestjs/plugin.json";
import nestModule from "@genara/nestjs/src/apply";
import manifestJson from "../plugin.json";
import module from "../src/apply";

const load = (raw: unknown) => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.manifest;
};

const stack = (): StackInput => ({
  plugins: [
    { manifest: load(baseManifest), module: baseModule },
    { manifest: load(nestManifest), module: nestModule },
    { manifest: load(manifestJson), module },
  ],
  services: [{ id: "svc-api" }],
  spec: stubSpec(),
  specData: MINI_SPEC,
});

test("writes what it owns", async () => {
  const store = new MemoryStore();
  const result = await runStack(store, stack());
  expect(result.errors).toEqual([]);
  expect(store.read("services/billing-api/src/health/health.controller.ts")).toContain("@Get('health')");
});

test("re-render stacks nothing", async () => {
  const store = new MemoryStore();
  await runStack(store, stack());
  await runStack(store, stack());
  expect(store.read("services/billing-api/src/app.module.ts")!.split("HealthModule").length - 1).toBe(2);
});

test("is deterministic (mandatory)", async () => {
  await assertDeterministic(stack());
});
```

- `runStack(store, input)` runs one pass on a `MemoryStore`. Errors are in `result.errors`. Nothing throws.
- Idempotence: call `runStack` twice on the **same** store. Then count (import, module entry).
  The earlier `assertAddRemoveStable` went away with the sync on 2026-09-07 (`KONZEPT.md` §5).
- `assertDeterministic(input)` is mandatory. It checks two fresh stores for byte-identical trees. On red, the message names the paths (`diffSnapshots`).
- `stubSpec()` is empty. Read `ctx.specData` (the raw document), not `ctx.spec`.
  `MINI_SPEC` provides the service `billing-api` (`svc-api`), two data types and three endpoints.
- Base plugins go into `package.json` as `workspace:*` devDependencies.
  For peers where only presence counts, a double with a minimal manifest is enough (template: `plugins/dockerfile/tests/apply.test.ts`).
- `tests/manifest.test.ts` with `assertManifestInSync` (above) belongs to it.
  A `satisfies(SPEC_VERSION, engines.spec)` checks against the installed spec version.

## Versioning and publish

SemVer applies unchanged from the old model:

- A published version is immutable.
- Republishing identical bytes is a no-op.
- **A patch must not move the output fingerprint.** The registry checks this on every patch and answers 409 otherwise.
  The fingerprint hashes manifest and bundle, not the generated files.
- A minor is additive. The registry does not check this yet. A major may change anything.

Rule of thumb: a description is a patch, a new option a minor, a different generated shape a major.

Publish runs with `genara plugin publish` or directly over the HTTP API of the registry. The steps:

1. POST of the bundle.
2. Validation.
3. Fingerprint from manifest and bundle.
4. Storage in the registry.

There is no publish double run. It was struck from the concept (`KONZEPT.md`, 2026-11-23).
So there is no determinism badge and no derived `ownedPaths`.

The first-party namespace `genara/*` is reserved. The registry is first-party only for now.
