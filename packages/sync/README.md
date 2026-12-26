# @genara-io/sync

The sync of a Genara project folder, for node: what `genara run` does to a folder, as a function that prints nothing.
The edits of a render land on the files on disk through the project's formatter (prettier, biome or the format
commands of `.genara/project.json`), hand edits outside them stay. Each changed line is looked up wherever it stands, and in
an edited line only the changed names are replaced. Where both changed the same the file keeps its own, and the
render's go next to it as `.rej`, a patch that `listConflicts` and `resolvePlaces` read. `.genara/spec.json` records the spec the folder now matches. Files under `genara/tasks/` are never deleted.

```ts
import { platformSync, syncFolder } from '@genara-io/sync';

const result = await syncFolder({
  root: '/path/to/repo',
  requestSync: platformSync({ apiBase: 'https://app.genara.io', token: process.env.GENARA_PAT!, projectId }),
});
// result.written, result.created, result.deleted, result.merged (hand edits kept), result.conflicts (a .rej beside each)
```

- `requestSync` is any function from the previous spec to `{ spec, changeSet, previous? }`: `platformSync` asks the
  platform; the local Studio passes the diff of two local renders.
- `format`: the format commands and whether this host lets them run (`{ declared: readFormatCommands(root), allowed }`).
  Left out, none run; `false` formats nothing at all.
- `store: new OverlayStore(new DiskStore(root))` makes it a dry run: nothing is written, and `listDiffs()` of the store
  then has the diff of each file that would change, and the text of each `.rej`.

Users: `genara run` and `genara watch`, the local render into a folder, git-publisher. The renders and change sets come
from `@genara-io/engine`. Which interface uses which package: [docs/PACKAGES.md](../../docs/PACKAGES.md).

```sh
bun run build
bun test
```
