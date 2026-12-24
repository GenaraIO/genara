#!/usr/bin/env bash
# Fills ctx/ for the genara-cli image from a Genara OSS checkout: the CLI packages, the SDK packages they need, the plugins.
# bench.py runs it on a clean worktree of HEAD. By hand: GENARA_OSS=<checkout> ./pack.sh && docker build -t genara-bench:oss-<commit> --build-arg GENARA_OSS_COMMIT=$(cat ctx/commit) .
set -euo pipefail
oss=${GENARA_OSS:?set GENARA_OSS to the Genara OSS checkout}
here=$(cd "$(dirname "$0")" && pwd)
ctx="$here/ctx"
rm -rf "$ctx" && mkdir -p "$ctx/pkgs" "$ctx/plugins" "$ctx/skills"
cd "$oss"
bun run build:packages
# A fresh checkout has no Prisma client yet; build:app imports it.
bun run prisma:generate
bun run build:app
# render-sync brings `genara pull` and `watch` (CLI 0.4.0 moved them out of local-workspace).
bun scripts/build-cli.ts --local extension-manager local-workspace model-editor plugin-authoring render-sync
for p in declaration engine genarajs model plugin-sdk plugin-testing; do (cd "packages/$p" && npm pack --silent --pack-destination "$ctx/pkgs" >/dev/null); done
for p in extension-manager local-workspace model-editor plugin-authoring render-sync; do (cd "dist/npm/$p" && npm pack --silent --pack-destination "$ctx/pkgs" >/dev/null); done
rsync -a --exclude node_modules --exclude tests --exclude '*.test.ts' plugins/ "$ctx/plugins/"
rsync -a skills/ "$ctx/skills/"
# A dirty checkout gets the suffix -dirty, so meta.json never names a commit that differs from what was packed.
echo "$(git rev-parse --short HEAD)$(git diff --quiet HEAD -- packages services plugins scripts skills || echo -dirty)" > "$ctx/commit"
python3 - "$ctx" <<'PY'
import json, pathlib, re, sys
ctx = pathlib.Path(sys.argv[1])
# genara-io-model-editor-local-0.2.0.tgz becomes @genara-io/model-editor-local; other names are not packed here.
deps = {'@genara-io/' + re.sub(r'^genara-io-(.+)-\d+\.\d+\.\d+\.tgz$', r'\1', p.name): f'file:./pkgs/{p.name}' for p in sorted((ctx / 'pkgs').glob('*.tgz'))}
# overrides: the --local file: links of the packed packages point at the checkout; here they take the packed files.
(ctx / 'package.json').write_text(json.dumps({'name': 'genara-bench-cli', 'private': True, 'dependencies': deps, 'overrides': deps}, indent=2))
PY
echo "packed $(cat "$ctx/commit") into $ctx"
