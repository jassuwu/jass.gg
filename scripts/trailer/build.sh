#!/bin/sh
# Bundle what runs in the browser. Uses only what is on this machine already.
cd "$(dirname "$0")/../.." || exit 1
mkdir -p /tmp/jass-trailer
for f in shots edit; do
  bun build "scripts/trailer/$f.ts" --outfile="/tmp/jass-trailer/$f.js" --target=browser >/dev/null || exit 1
done
