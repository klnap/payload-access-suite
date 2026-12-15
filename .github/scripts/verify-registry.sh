#!/usr/bin/env bash
set -euo pipefail

version=${1:?version}
sha512=${2:?archive digest}
source_sha=${3:?source commit}
name=@klnap/payload-access-suite
node .github/scripts/check-npm-release.mjs "$name" "$version" "$sha512" "$source_sha" klnap/payload-access-suite

# Use npm's own registry and Sigstore verifiers in an isolated, script-free consumer.
dir=$(mktemp -d)
trap 'rm -r -- "$dir"' EXIT
cd "$dir"
printf '{"private":true}\n' > package.json
export npm_config_registry=https://registry.npmjs.org/
npm install --ignore-scripts --legacy-peer-deps --no-audit --no-fund --save-exact "$name@$version"
npm audit signatures
curl --fail --silent --show-error "https://registry.npmjs.org/$name/-/payload-access-suite-$version.tgz" |
  openssl dgst -sha512 -r | cut -d ' ' -f1 | grep -Fx "$sha512"
