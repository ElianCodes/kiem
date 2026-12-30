#!/usr/bin/env bash
# Prepare an isolated copy. The example in the repository stays untouched.
set -euo pipefail
out=$1
packs=$(realpath "${2:-.kiem/artifacts}")
version=${VERSION:-$(node -p "require('./package.json').version")}
mkdir -p "$out"
cp -R examples/forms/{kiem.config.json,src} "$out"
echo '{"private":true,"type":"module"}' > "$out/package.json"
echo '<p>{{ address }}</p>' > "$out/src/pages/where.kiem"
cat > "$out/src/pages/where.page.ts" <<'TS'
export const render = 'request'
export const load = ({ request }) => ({ address: request.url })
TS
cd "$out"
npm install --ignore-scripts --no-fund --no-audit "kiem@file:$packs/kiemlabs-kiem-$version.tgz" \
  "$packs"/kiemlabs-{cloudflare,markdown,node}-"$version.tgz" playwright@1.62.1
node node_modules/kiem/bin/kiem.mjs build
