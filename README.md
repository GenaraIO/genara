# Genara

One workspace, four packages:

| Path | What it is |
| --- | --- |
| `apps/genara-oss` | Genara OSS: the modeling studio, MCP server, code generator and command line. Start with its [README](apps/genara-oss/README.md). |
| `packages/sdk` | `@genara-io/sdk`: the plugin SDK. [Writing a plugin](packages/sdk/AUTHORING.md). |
| `packages/sdk-spec` | `@genara-io/sdk-spec`: the project specification, schemas and types. |
| `packages/mcp-core` | `@genara-io/mcp-core`: the MCP tools behind one backend interface. |

## Build

You need [Bun](https://bun.sh) and Node 24. Run from this folder:

```sh
bun install
bun run build        # the packages first, then the app
bun run smoke        # the program starts from an empty folder
./apps/genara-oss/dist/genara-oss serve
```

`bun run typecheck` and `bun run test` check the app. Each package has its own `test` script.
