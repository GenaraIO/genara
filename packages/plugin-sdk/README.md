
Build without code splitting: with splitting, bun drops `export * from '@genara-io/declaration'` from the
entry files (measured bun 1.4.5 / bunup 0.16.32, 2026-12-16), so `@genara-io/plugin-sdk/declaration` exported nothing.
