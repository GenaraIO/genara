# @genara-io/plugin-testing

The test harness for Genara plugins: run a stack in memory, assert determinism, diff two runs, seed a
spec with databases and buckets, and `MINI_SPEC`, a small but schema-valid specification. A plugin
takes it as a devDependency; the preview services use `./mini-spec` as their sample project.

Cut out of `@genara-io/plugin-sdk` on 2026-12-16. Subpaths: `.` (harness), `./mini-spec`.
