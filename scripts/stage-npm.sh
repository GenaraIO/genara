#!/usr/bin/env bash
# Stages every package folder whose version npm lacks (npm stage publish); a maintainer makes it public with 2FA:
# npm stage approve <stage-id>, or Approve under Staged Packages on npmjs.com. npm-publish.yml runs this.
#
#   bash scripts/stage-npm.sh <title> <folder>...    DRY_RUN=true stages nothing; NPM_TAG is the dist-tag (latest)
#
# Versions already on npm or already staged are skipped, so running it again is safe. A package npm does not know
# yet is refused: trusted publishing is set up per package on npmjs.com, which needs a first version by hand.
# One failing package does not hold back the others; the exit code says whether any failed.
set -euo pipefail

title=$1
shift
staged=""
skipped=""
failed=""
tag=${NPM_TAG:-latest}
summary=${GITHUB_STEP_SUMMARY:-/dev/stdout}

for dir in "$@"; do
  name=$(jq -r .name "$dir/package.json")
  version=$(jq -r .version "$dir/package.json")
  # Prints the version when it exists on npm, nothing (or an error) when the package or version is missing.
  if [ "$(npm view "$name@$version" version 2>/dev/null || true)" = "$version" ]; then
    echo "$name@$version is on npm already, skipped"
    skipped="$skipped $name@$version"
    continue
  fi
  # A staged version waits for its approval; staging it again would be refused. An unreadable list reads as empty.
  if npm stage list "$name" --json 2>/dev/null | jq -e --arg v "$version" '[.. | objects | select(.version? == $v)] | length > 0' >/dev/null 2>&1; then
    echo "$name@$version is staged already and waits for its approval, skipped"
    skipped="$skipped $name@$version(staged)"
    continue
  fi
  if [ -z "$(npm view "$name" name 2>/dev/null || true)" ]; then
    echo "::error::$name is not on npm yet. Publish its first version by hand (npm publish --access public in $dir), then register this workflow as its trusted publisher on npmjs.com."
    failed="$failed $name@$version"
    continue
  fi
  flags=(--access public --provenance --tag "$tag")
  [ "${DRY_RUN:-false}" = "true" ] && flags+=(--dry-run)
  echo "::group::npm stage publish $name@$version --tag $tag"
  # bun packs it: a workspace:^ dependency becomes ^<version of that package>, which npm would publish verbatim.
  packed=$(mktemp -d)
  tarball="$packed/$(cd "$dir" && bun pm pack --destination "$packed" --quiet | tail -1 | xargs basename)"
  log="$packed/stage.log"
  if (cd "$dir" && npm stage publish "$tarball" "${flags[@]}" 2>&1 | tee "$log"; exit "${PIPESTATUS[0]}"); then
    staged="$staged $name@$version"
  elif grep -q "Cannot stage previously published version" "$log"; then
    # Approved while this run was on its way: it is on npm now.
    echo "$name@$version was published meanwhile, skipped"
    skipped="$skipped $name@$version"
  else
    # 404: no trusted publisher for this repository and workflow. 403 "OIDC permission denied": it lacks "npm stage publish".
    echo "::error::npm stage publish $name@$version failed. On npmjs.com, register this workflow as the trusted publisher of $name with the permission npm stage publish."
    failed="$failed $name@$version"
  fi
  rm -rf "$packed"
  echo "::endgroup::"
done

{
  echo "## $title"
  [ "${DRY_RUN:-false}" = "true" ] && echo "_dry run: nothing was staged_"
  echo
  echo "Staged under the dist-tag $tag:${staged:- nothing}"
  if [ -n "$staged" ] && [ "${DRY_RUN:-false}" != "true" ]; then
    echo
    echo "Make them public with 2FA, in this order: Staged Packages on npmjs.com, or \`npm stage list <name>\` and \`npm stage approve <stage-id>\`."
  fi
  echo
  echo "Already on npm or staged:${skipped:- nothing}"
  echo
  echo "Failed:${failed:- nothing}"
  echo
} >> "$summary"
[ -z "$failed" ]
