#!/usr/bin/env bash
# Writes a version (default: scripts/version.sh) into the app's manifests for a release build.
# CI runs this before building; the stamped files are never committed (they stay at 0.0.0).
set -euo pipefail
cd "$(dirname "$0")/.."
v="${1:-$(./scripts/version.sh)}"
[[ "$v" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "not a version: $v" >&2; exit 1; }
node -e '
const fs = require("fs"); const v = process.argv[1];
for (const f of ["package.json", "src-tauri/tauri.conf.json"]) {
  const j = JSON.parse(fs.readFileSync(f, "utf8")); j.version = v;
  fs.writeFileSync(f, JSON.stringify(j, null, 2) + "\n");
}' "$v"
perl -0pi -e 's/^version = "[^"]*"/version = "'"$v"'"/m' src-tauri/Cargo.toml
echo "$v"
