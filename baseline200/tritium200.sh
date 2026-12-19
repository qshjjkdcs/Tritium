#!/usr/bin/env sh
# Tritium 200 baseline launcher (macOS / Linux). Requires Node.js >= 18 on PATH.
exec node "$(dirname "$0")/tritium200.mjs" "$@"
