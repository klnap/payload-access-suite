#!/usr/bin/env bash
set -euo pipefail

version=${1:?version}
source_sha=${2:?source commit}
sha512=${3:?archive digest}
export GH_REPO=klnap/payload-access-suite
tag="v$version"
archive="klnap-payload-access-suite-$version.tgz"
test "$(gh api "repos/$GH_REPO/commits/$tag" --jq .sha)" = "$source_sha"
test "$(gh api "repos/$GH_REPO/releases/tags/$tag" --jq '.immutable and (.draft | not) and (.prerelease | not)')" = true
dir=$(mktemp -d)
trap 'rm -r -- "$dir"' EXIT
gh release download "$tag" -D "$dir" -p "$archive" -p SHA256SUMS -p SHA512SUMS
cd "$dir"
printf '%s  %s\n' "$sha512" "$archive" | sha512sum -c
sha256sum "$archive" | cmp - SHA256SUMS
sha512sum "$archive" | cmp - SHA512SUMS
echo "Verified immutable $tag, source, archive and checksums"
