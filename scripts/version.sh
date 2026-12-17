#!/usr/bin/env bash
# Prints this build's version, 0.0.N. N goes up by 1 with every merge to main: it counts the
# commits on main's first-parent line after BASE, the last commit before versions started.
# Needs the full history (actions/checkout with fetch-depth: 0).
set -euo pipefail
cd "$(dirname "$0")/.."
BASE=38
count=$(git rev-list --first-parent --count HEAD)
n=$((count - BASE))
if (( n < 1 )); then n=0; fi
echo "0.0.$n"
