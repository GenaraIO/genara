# @genara-io/declaration

Model declarations for Genara plugins: field constraints and their pattern checks, the built-in
TypeScript, Python and Go declaration profiles, previews and enum rendering. No runtime dependency.

Cut out of `@genara-io/plugin-sdk` on 2026-12-16. The SDK re-exports this package under
`@genara-io/plugin-sdk/declaration`; the web frontend and other readers import it directly.

```sh
bun install
bun run build       # dist/ via bunup
bun run test:ci     # coverage gate, see bunfig.toml
```
