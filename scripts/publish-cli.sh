#!/usr/bin/env bash
# Publishes the FIRST version of the command line packages (dist/npm/<service>, built by scripts/build-cli.ts) by hand.
# Trusted publishing can only be set up for a package that exists; once it is, npm-publish.yml stages every later
# version and this script is not needed any more.
#
#   bash scripts/publish-cli.sh            build the web app and the packages, then publish them
#   bash scripts/publish-cli.sh --dry-run  the same with npm publish --dry-run
set -euo pipefail
cd "$(dirname "$0")/.."

dry=()
[ "${1:-}" = "--dry-run" ] && dry=(--dry-run)

# The packages bundle the workspace libraries as npm dependencies: their versions must be on npm first
# (npm-publish.yml publishes them), or the CLI installs broken.
missing=0
for lib in genarajs model declaration plugin-sdk engine plugin-testing; do
  version=$(node -p "require('./packages/$lib/package.json').version")
  if [ -z "$(npm view "@genara-io/$lib@$version" version 2>/dev/null)" ]; then
    echo "@genara-io/$lib@$version is not on npm yet: publish it first (npm-publish.yml, Run workflow)."
    missing=1
  fi
done
[ "$missing" = 0 ] || exit 1

bun run prisma:generate
bun run build:app
bun scripts/build-cli.ts

for service in extension-manager render-sync model-editor plugin-authoring local-workspace; do
  name=$(node -p "require('./dist/npm/$service/package.json').name + '@' + require('./dist/npm/$service/package.json').version")
  if [ -n "$(npm view "$name" version 2>/dev/null)" ]; then
    echo "$name is on npm already, skipped."
    continue
  fi
  echo "publishing $name"
  (cd "dist/npm/$service" && npm publish --access public ${dry[@]+"${dry[@]}"})
done

echo "Done. For development, link this checkout again: bun scripts/build-cli.ts --local"
